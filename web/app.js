(() => {
  "use strict";

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const PAPER_CATALOG = [
    {id:"physics_1",group:"physics",bn:"পদার্থবিজ্ঞান ১ম পত্র",en:"Physics 1st Paper",count:11},
    {id:"physics_2",group:"physics",bn:"পদার্থবিজ্ঞান ২য় পত্র",en:"Physics 2nd Paper",count:11},
    {id:"chemistry_1",group:"chemistry",bn:"রসায়ন ১ম পত্র",en:"Chemistry 1st Paper",count:5},
    {id:"chemistry_2",group:"chemistry",bn:"রসায়ন ২য় পত্র",en:"Chemistry 2nd Paper",count:5},
    {id:"botany",group:"biology",bn:"উদ্ভিদবিজ্ঞান (Botany)",en:"Botany",count:12},
    {id:"zoology",group:"biology",bn:"প্রাণিবিজ্ঞান (Zoology)",en:"Zoology",count:12}
  ];
  const state = {
    lang:localStorage.getItem("spl_lang") || "bn",
    dark:localStorage.getItem("spl_dark") === "1",
    page:"dashboard",
    candidates:[],
    scanResults:[],
    scanning:false,
    paused:false,
    scanCursor:0,
    scanMode:"merge",
    currentChapter:null,
    pdfBlob:null,
    pdfUrl:null,
    pdfFileName:"Smart-Page-Library.pdf",
    db:null
  };

  function tr(bn,en){ return state.lang === "bn" ? bn : en; }
  function bnDigits(value){
    const map = "০১২৩৪৫৬৭৮৯";
    return String(value).replace(/[0-9]/g, c => map[Number(c)]);
  }
  function countText(n){ return state.lang === "bn" ? bnDigits(n) : String(n); }
  function showToast(message, type){
    const el = $("#toast");
    el.textContent = message;
    el.className = "toast show" + (type === "error" ? " error" : "");
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => { el.className = "toast"; }, 3300);
  }
  function applyLanguage(){
    document.documentElement.lang = state.lang;
    $$("[data-bn][data-en]").forEach(el => { el.textContent = state.lang === "bn" ? el.dataset.bn : el.dataset.en; });
    $$("[data-placeholder-bn][data-placeholder-en]").forEach(el => { el.placeholder = state.lang === "bn" ? el.dataset.placeholderBn : el.dataset.placeholderEn; });
    $("#languageBtn").textContent = state.lang === "bn" ? "EN" : "বাং";
    $("#languageChoices").querySelectorAll("button").forEach(btn => btn.classList.toggle("selected", btn.dataset.language === state.lang));
    const pageTitle = $(".nav-btn.active span:nth-child(2)");
    if(pageTitle) $("#currentPageTitle").textContent = pageTitle.textContent;
    updateScanCounters();
    renderResults();
    renderLibrary();
    renderDashboard();
  }
  function setLanguage(lang){
    state.lang = lang;
    localStorage.setItem("spl_lang", lang);
    applyLanguage();
  }
  function setTheme(dark){
    state.dark = Boolean(dark);
    document.body.classList.toggle("dark", state.dark);
    localStorage.setItem("spl_dark", state.dark ? "1" : "0");
    $("#themeBtn").textContent = state.dark ? "☀" : "☾";
    $("#themeSwitch").setAttribute("aria-checked", state.dark ? "true" : "false");
  }
  function openPage(name){
    state.page = name;
    $$(".page").forEach(el => el.classList.toggle("active", el.id === "page-" + name));
    $$(".nav-btn").forEach(el => el.classList.toggle("active", el.dataset.page === name));
    const active = $(".nav-btn.active span:nth-child(2)");
    $("#currentPageTitle").textContent = active ? active.textContent : name;
    $("#sidebar").classList.remove("open");
    $("#mobileOverlay").classList.remove("visible");
    if(name === "library") renderLibrary();
    if(name === "dashboard") renderDashboard();
    window.scrollTo({top:0,behavior:"smooth"});
  }

  function openDatabase(){
    if(state.db) return Promise.resolve(state.db);
    return new Promise((resolve,reject) => {
      const request = indexedDB.open("smart-page-library-web",1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if(!db.objectStoreNames.contains("chapters")) db.createObjectStore("chapters",{keyPath:"id"});
      };
      request.onsuccess = () => { state.db = request.result; resolve(state.db); };
      request.onerror = () => reject(request.error || new Error("IndexedDB unavailable"));
    });
  }
  async function getAllChapters(){
    const db = await openDatabase();
    return new Promise((resolve,reject) => {
      const tx = db.transaction("chapters","readonly");
      const req = tx.objectStore("chapters").getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }
  async function getChapter(id){
    const db = await openDatabase();
    return new Promise((resolve,reject) => {
      const tx = db.transaction("chapters","readonly");
      const req = tx.objectStore("chapters").get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }
  async function putChapter(chapter){
    const db = await openDatabase();
    return new Promise((resolve,reject) => {
      const tx = db.transaction("chapters","readwrite");
      tx.objectStore("chapters").put(chapter);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }
  async function deleteChapterRecord(id){
    const db = await openDatabase();
    return new Promise((resolve,reject) => {
      const tx = db.transaction("chapters","readwrite");
      tx.objectStore("chapters").delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }
  async function clearAllRecords(){
    const db = await openDatabase();
    return new Promise((resolve,reject) => {
      const tx = db.transaction("chapters","readwrite");
      tx.objectStore("chapters").clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  function paperById(id){ return PAPER_CATALOG.find(p => p.id === id); }
  function paperTitle(paper){ return paper ? (state.lang === "bn" ? paper.bn : paper.en) : ""; }
  function defaultChapter(num){ return state.lang === "bn" ? "অধ্যায় " + bnDigits(num) : "Chapter " + num; }
  function subjectTitle(group){
    const map = {
      physics:["পদার্থবিজ্ঞান","Physics"],
      chemistry:["রসায়ন","Chemistry"],
      biology:["জীববিজ্ঞান","Biology"]
    };
    return map[group] ? map[group][state.lang === "bn" ? 0 : 1] : group;
  }
  function chapterTitle(chapter){
    return chapter.customTitle && chapter.customTitle.trim() ? chapter.customTitle.trim() : defaultChapter(chapter.chapterNumber);
  }
  function chapterId(paperId,num){ return paperId + "_ch_" + num; }
  function initSelects(){
    const select = $("#paperSelect");
    select.innerHTML = PAPER_CATALOG.map(p => '<option value="' + p.id + '">' + paperTitle(p) + '</option>').join("");
    select.value = "physics_1";
    renderChapterOptions();
    $("#libraryFilter").value = "all";
  }
  function renderChapterOptions(){
    const p = paperById($("#paperSelect").value) || PAPER_CATALOG[0];
    const select = $("#chapterSelect");
    const old = Number(select.value || 1);
    select.innerHTML = Array.from({length:p.count},(_,i) => {
      const n = i+1;
      return '<option value="' + n + '">' + defaultChapter(n) + '</option>';
    }).join("");
    select.value = String(Math.min(Math.max(1,old),p.count));
  }

  function extractCandidates(raw){
    const out = [];
    if(!raw) return out;
    const hashAt = raw.indexOf("#");
    const queryAt0 = raw.indexOf("?");
    const queryAt = queryAt0 >= 0 && (hashAt < 0 || queryAt0 < hashAt) ? queryAt0 : raw.length;
    const hashPos = hashAt < 0 ? raw.length : hashAt;
    let pathStart = raw.indexOf("://");
    pathStart = pathStart >= 0 ? raw.indexOf("/",pathStart+3) : raw.indexOf("/");
    if(pathStart < 0 || pathStart >= Math.min(queryAt,hashPos)) pathStart = Math.min(queryAt,hashPos);
    const pathEnd = Math.min(queryAt,hashPos);
    const path = raw.slice(pathStart,pathEnd);
    const segments = path.split("/");
    let cursor = pathStart;
    const lastNonEmpty = segments.map((s,i)=>s ? i : -1).filter(i=>i>=0).pop();
    const pageNames = ["page","pages","pg","p","page_no","pageno","pagenum","page_number","image","images","img","scan"];
    const chapterDirs = ["ch","chap","chapter","chapters"];
    const bookDirs = ["book","books","vol","volume"];
    const numRegex = /\d+/g;
    segments.forEach((segment,index) => {
      const ext = segment.match(/\.(jpe?g|png|webp|gif)$/i);
      const stem = ext ? segment.slice(0,ext.index) : segment;
      const prev = (segments[index-1] || "").toLowerCase();
      let match;
      numRegex.lastIndex = 0;
      const matches = [];
      while((match = numRegex.exec(stem)) !== null) matches.push({raw:match[0],start:match.index,end:numRegex.lastIndex});
      matches.forEach((m,matchIndex) => {
        const prefix = stem.slice(0,m.start).toLowerCase();
        const value = Number(m.raw);
        if(!Number.isSafeInteger(value)) return;
        const explicitPage = /(?:^|[^a-z])(page|pg|p)[-_]?$/.test(prefix);
        const explicitChapter = /(?:^|[^a-z])(ch|chap|chapter)[-_]?$/.test(prefix) || (stem === m.raw && chapterDirs.includes(prev));
        const explicitBook = /(?:^|[^a-z])(book|bk|vol)[-_]?$/.test(prefix) || (stem === m.raw && bookDirs.includes(prev));
        const other = /(?:^|[^a-z])(part|unit|sec|id)[-_]?$/.test(prefix);
        const parentPage = pageNames.includes(prev);
        let role = explicitChapter ? "chapter" : explicitBook ? "book" : "page";
        let score = 25;
        if(index === lastNonEmpty && explicitPage) score = 98;
        else if(index === lastNonEmpty && stem === m.raw && ext) score = 90;
        else if(index === lastNonEmpty && parentPage && stem === m.raw) score = 88;
        else if(index === lastNonEmpty && (explicitChapter || explicitBook || other)) score = 40;
        else if(index === lastNonEmpty && matches.length === 1) score = 72;
        else if(index === lastNonEmpty) score = matchIndex === matches.length-1 ? 70 : 62;
        else if(explicitPage) score = 60;
        out.push({id:"path_" + (cursor+m.start),raw:m.raw,value:value,pad:m.raw.length>1 && m.raw[0]==="0" ? m.raw.length : 1,start:cursor+m.start,end:cursor+m.end,label:"/" + segment,role:role,score:score});
      });
      cursor += segment.length + 1;
    });
    if(queryAt < hashPos){
      const query = raw.slice(queryAt+1,hashPos);
      let offset = queryAt+1;
      query.split("&").forEach(pair => {
        const eq = pair.indexOf("=");
        if(eq > 0){
          const key = pair.slice(0,eq).toLowerCase();
          const val = pair.slice(eq+1);
          let match;
          numRegex.lastIndex = 0;
          while((match = numRegex.exec(val)) !== null){
            const value = Number(match[0]);
            if(!Number.isSafeInteger(value)) continue;
            const role = ["ch","chap","chapter","chapter_no","chapterno"].includes(key) ? "chapter" : ["book","book_id","bookid","bk","vol"].includes(key) ? "book" : "page";
            const score = ["page","pg","p","page_no","pageno","pagenum","page_number"].includes(key) ? (val === match[0] ? 100 : 92) : (role !== "page" ? 25 : 68);
            out.push({id:"query_" + (offset+eq+1+match.index),raw:match[0],value:value,pad:match[0].length>1 && match[0][0]==="0" ? match[0].length : 1,start:offset+eq+1+match.index,end:offset+eq+1+numRegex.lastIndex,label:"?" + key + "=" + val,role:role,score:score});
          }
        }
        offset += pair.length + 1;
      });
    }
    const seen = new Set();
    return out.filter(x => { if(seen.has(x.start)) return false; seen.add(x.start); return true; })
      .sort((a,b)=>b.score-a.score || b.start-a.start);
  }

  function fillCandidateSelect(select, candidates, placeholder){
    select.innerHTML = '<option value="">' + placeholder + '</option>' + candidates.map(c => {
      const index = state.candidates.indexOf(c);
      return '<option value="' + index + '">' + c.label + ' → ' + c.raw + ' (' + c.value + ')</option>';
    }).join("");
    select.disabled = candidates.length === 0;
  }
  function detectSource(){
    const raw = $("#sourceUrl").value.trim();
    const message = $("#detectorMessage");
    state.candidates = extractCandidates(raw);
    const pageCandidates = state.candidates.filter(c => c.role === "page");
    const chapterCandidates = state.candidates.filter(c => c.role === "chapter");
    const bookCandidates = state.candidates.filter(c => c.role === "book");
    fillCandidateSelect($("#pageToken"),pageCandidates,tr("পেজ নম্বর বাছুন","Choose page token"));
    fillCandidateSelect($("#chapterToken"),chapterCandidates,tr("নেই","None"));
    fillCandidateSelect($("#bookToken"),bookCandidates,tr("নেই","None"));
    if(!raw){
      message.textContent = tr("একটি URL দিলে এখানে শনাক্ত করা নম্বরগুলো দেখাবে।","Detected number tokens will appear here after you enter a URL.");
      $("#detectorBox").classList.remove("detected");
      return;
    }
    try{
      const u = new URL(raw);
      if(!["http:","https:"].includes(u.protocol)) throw new Error("scheme");
    }catch(_){
      message.textContent = tr("সঠিক HTTP/HTTPS URL দিন।","Enter a valid HTTP/HTTPS URL.");
      $("#detectorBox").classList.remove("detected");
      return;
    }
    if(!state.candidates.length){
      message.textContent = tr("URL-এ কোনো নম্বর শনাক্ত হয়নি। সরাসরি একাধিক URL পেস্ট করতে পারেন।","No numeric token was found. You can paste multiple direct URLs below.");
      $("#detectorBox").classList.remove("detected");
      return;
    }
    $("#detectorBox").classList.add("detected");
    const pages = pageCandidates;
    if(pages.length){
      $("#pageToken").value = String(state.candidates.indexOf(pages[0]));
      $("#startNumber").value = String(pages[0].value);
      const ambiguity = pages.length > 1 && pages[0].score - pages[1].score <= 15 && pages[0].score < 95;
      message.textContent = ambiguity
        ? tr("একাধিক সম্ভাব্য পেজ নম্বর পাওয়া গেছে। সঠিক টোকেনটি নিজে নির্বাচন করুন।","Multiple possible page tokens were found. Select the correct one yourself.")
        : tr("পেজ নম্বর শনাক্ত হয়েছে: ","Detected page number: ") + pages[0].raw + tr(" • "," • ") + pages[0].label;
    }else{
      message.textContent = tr("নম্বর পাওয়া গেছে, তবে কোনটি পেজ নম্বর তা নির্বাচন করতে হবে।","Numbers found, but the page number needs to be selected.");
    }
    if(chapterCandidates.length) $("#chapterToken").value = String(state.candidates.indexOf(chapterCandidates[0]));
    if(bookCandidates.length) $("#bookToken").value = String(state.candidates.indexOf(bookCandidates[0]));
  }

  function safePublicUrl(raw){
    try{
      const u = new URL(raw);
      if(!["http:","https:"].includes(u.protocol)) return false;
      const h = u.hostname.toLowerCase();
      if(h === "localhost" || h.endsWith(".local") || h === "0.0.0.0" || h === "::1") return false;
      if(/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h)) return false;
      const m = h.match(/^172\.(\d+)\./);
      if(m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return false;
      return true;
    }catch(_){ return false; }
  }
  function replaceTokens(base, tokens){
    let result = base;
    tokens.filter(Boolean).sort((a,b)=>b.start-a.start).forEach(item => {
      result = result.slice(0,item.start) + item.value + result.slice(item.end);
    });
    return result;
  }
  function padNumber(num,width){
    return width > 1 ? String(num).padStart(width,"0") : String(num);
  }
  function buildScanList(){
    const direct = $("#directUrls").value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    let list = [];
    if(direct.length){
      if(direct.length > 500) throw new Error(tr("একবারে সর্বোচ্চ ৫০০টি URL যাচাই করা যাবে।","A maximum of 500 URLs can be checked at once."));
      list = direct.map((url,i)=>({url:url,pageNumber:i+1}));
    }else{
      const base = $("#sourceUrl").value.trim();
      if(!safePublicUrl(base)) throw new Error(tr("একটি নিরাপদ পাবলিক HTTP/HTTPS URL দিন।","Enter a safe public HTTP/HTTPS URL."));
      const pageIndex = $("#pageToken").value;
      if(pageIndex === "") throw new Error(tr("পেজ নম্বর টোকেন নির্বাচন করুন।","Select the page number token."));
      const candidate = state.candidates[Number(pageIndex)];
      if(!candidate) throw new Error(tr("পেজ নম্বর শনাক্ত করুন।","Detect the page number first."));
      const start = Number($("#startNumber").value);
      const count = Number($("#pageCount").value);
      if(!Number.isInteger(start) || start < 0 || !Number.isInteger(count) || count < 1 || count > 300) throw new Error(tr("শুরুর পেজ ও পেজ সংখ্যা সঠিক দিন (১–৩০০)।","Enter a valid start page and page count (1–300)."));
      const chapterIndex = $("#chapterToken").value;
      const bookIndex = $("#bookToken").value;
      const chapterCandidate = chapterIndex === "" ? null : state.candidates[Number(chapterIndex)];
      const bookCandidate = bookIndex === "" ? null : state.candidates[Number(bookIndex)];
      const chapterValue = $("#chapterTokenValue").value.trim();
      const bookValue = $("#bookTokenValue").value.trim();
      for(let i=0;i<count;i++){
        const tokens = [{...candidate,value:padNumber(start+i,candidate.pad)}];
        if(chapterCandidate && chapterValue !== "") tokens.push({...chapterCandidate,value:padNumber(Number(chapterValue),chapterCandidate.pad)});
        if(bookCandidate && bookValue !== "") tokens.push({...bookCandidate,value:padNumber(Number(bookValue),bookCandidate.pad)});
        list.push({url:replaceTokens(base,tokens),pageNumber:start+i});
      }
    }
    const invalid = list.find(x=>!safePublicUrl(x.url));
    if(invalid) throw new Error(tr("এক বা একাধিক URL নিরাপদ HTTP/HTTPS লিংক নয়।","One or more URLs are not safe HTTP/HTTPS links."));
    const seen = new Set();
    list = list.filter(x=>{ if(seen.has(x.url)) return false; seen.add(x.url); return true; });
    if(!list.length) throw new Error(tr("যাচাই করার মতো কোনো URL নেই।","There are no URLs to validate."));
    return list;
  }

  function relayRequestUrl(url){
    const relay = ($("#relayUrl") ? $("#relayUrl").value.trim() : localStorage.getItem("spl_relay") || "");
    if(!relay) return url;
    return relay + (relay.includes("?") ? "&" : "?") + "url=" + encodeURIComponent(url);
  }
  function statusMeta(status){
    const map = {
      VALID:["সঠিক","Valid","status-valid"],
      MISSING:["অনুপস্থিত","Missing","status-missing"],
      BLOCKED:["ব্লকড","Blocked","status-blocked"],
      RATE_LIMITED:["রেট লিমিট","Rate limit","status-rate"],
      SERVER_ERROR:["সার্ভার সমস্যা","Server error","status-error"],
      NETWORK_ERROR:["নেটওয়ার্ক","Network error","status-error"],
      TIMEOUT:["টাইমআউট","Timeout","status-error"],
      INVALID_IMAGE:["ভুল ছবি","Invalid image","status-invalid"],
      PENDING:["অপেক্ষমাণ","Pending","status-pending"]
    };
    const m = map[status] || map.PENDING;
    return {label:state.lang==="bn"?m[0]:m[1],className:m[2]};
  }
  async function validateUrl(url, allowRetry){
    if(!safePublicUrl(url)) return {status:"INVALID_IMAGE",detail:tr("অনিরাপদ URL","Unsafe URL")};
    const endpoint = relayRequestUrl(url);
    let attempt = 0;
    while(true){
      const controller = new AbortController();
      const timer = setTimeout(()=>controller.abort(),15000);
      try{
        const response = await fetch(endpoint,{method:"GET",cache:"no-store",signal:controller.signal});
        clearTimeout(timer);
        if(!response.ok){
          if((response.status === 404 || response.status === 410) && allowRetry && attempt === 0){ attempt++; await new Promise(r=>setTimeout(r,500)); continue; }
          const status = response.status === 404 || response.status === 410 ? "MISSING" : response.status === 403 ? "BLOCKED" : response.status === 429 ? "RATE_LIMITED" : response.status >= 500 ? "SERVER_ERROR" : "NETWORK_ERROR";
          return {status:status,httpCode:response.status,detail:"HTTP " + response.status};
        }
        const blob = await response.blob();
        if(blob.size > 20*1024*1024) return {status:"INVALID_IMAGE",httpCode:response.status,detail:tr("ছবিটি ২০ MB-এর বেশি","Image exceeds 20 MB")};
        const buffer = await blob.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const jpeg = bytes.length >= 3 && bytes[0]===0xff && bytes[1]===0xd8 && bytes[2]===0xff;
        const png = bytes.length >= 8 && bytes[0]===0x89 && bytes[1]===0x50 && bytes[2]===0x4e && bytes[3]===0x47;
        const gif = bytes.length >= 6 && String.fromCharCode(...bytes.slice(0,3))==="GIF";
        const webp = bytes.length >= 12 && String.fromCharCode(...bytes.slice(0,4))==="RIFF" && String.fromCharCode(...bytes.slice(8,12))==="WEBP";
        if(!(jpeg || png || gif || webp)) return {status:"INVALID_IMAGE",httpCode:response.status,detail:tr("রেসপন্সটি বৈধ ইমেজ নয়","Response is not a valid image")};
        let width=0,height=0;
        try{
          const bitmap = await createImageBitmap(blob);
          width=bitmap.width;height=bitmap.height;bitmap.close();
        }catch(_){ return {status:"INVALID_IMAGE",httpCode:response.status,detail:tr("ইমেজ ডিকোড করা যায়নি","Image could not be decoded")}; }
        return {status:"VALID",httpCode:response.status,width:width,height:height,byteSize:blob.size};
      }catch(error){
        clearTimeout(timer);
        if(error && error.name === "AbortError") return {status:"TIMEOUT",detail:tr("১৫ সেকেন্ডে সাড়া পাওয়া যায়নি","No response within 15 seconds")};
        return {status:"NETWORK_ERROR",detail:tr("CORS, নেটওয়ার্ক বা রিলে সংযোগ সমস্যা","CORS, network, or relay connection error")};
      }
    }
  }
  function updateScanCounters(){
    const all = state.scanResults || [];
    const valid = all.filter(x=>x.status==="VALID").length;
    const failed = all.filter(x=>x.status!=="VALID" && x.status!=="PENDING").length;
    const done = all.filter(x=>x.status!=="PENDING").length;
    $("#resultTotal").textContent = countText(all.length);
    $("#resultValid").textContent = countText(valid);
    $("#resultFailed").textContent = countText(failed);
    const pct = all.length ? Math.round(done/all.length*100) : 0;
    $("#progressPercent").textContent = countText(pct) + "%";
    $("#progressBar").style.width = pct + "%";
    $("#progressText").textContent = all.length ? tr("যাচাই হয়েছে ","Validated ") + countText(done) + " / " + countText(all.length) : tr("স্ক্যান শুরু হয়নি","Scan not started");
    $("#saveChapterBtn").disabled = valid === 0 || state.scanning;
    $("#retryFailedBtn").disabled = failed === 0 || state.scanning;
  }
  function renderResults(){
    const container = $("#scanResults");
    if(!container) return;
    updateScanCounters();
    if(!state.scanResults.length){
      container.classList.add("empty-scan");
      container.innerHTML = '<div class="scan-placeholder"><div class="scan-placeholder-icon">⌁</div><strong>' + tr("স্ক্যানের জন্য প্রস্তুত","Ready to scan") + '</strong><p>' + tr("বাম পাশের ফর্ম পূরণ করে লিংক তৈরি ও যাচাই করুন।","Fill in the form and generate your page links.") + '</p></div>';
      return;
    }
    container.classList.remove("empty-scan");
    container.innerHTML = state.scanResults.map((item,index)=>{
      const meta=statusMeta(item.status);
      const suffix = item.width ? item.width + " × " + item.height + " px · " + (item.byteSize/1024).toFixed(0) + " KB" : (item.detail || "");
      return '<div class="scan-row"><span class="scan-number">' + countText(item.pageNumber) + '</span><div class="scan-url"><strong title="' + escapeHtml(item.url) + '">' + escapeHtml(item.url) + '</strong><small>' + escapeHtml(suffix) + '</small></div><span class="status-tag ' + meta.className + '">' + meta.label + '</span></div>';
    }).join("");
  }
  function setScanStatus(kind,bn,en){
    const pill=$("#scanState");
    pill.className="live-pill " + kind;
    pill.innerHTML="<i></i><span>" + tr(bn,en) + "</span>";
  }
  async function runScan(list, indices){
    state.scanning=true;state.paused=false;
    $("#pauseScanBtn").disabled=false;
    $("#pauseScanBtn").textContent=tr("পজ","Pause");
    $("#startScanBtn").disabled=true;
    $("#saveChapterBtn").disabled=true;
    setScanStatus("running","স্ক্যান চলছে","Scanning");
    const targets = indices || list.map((_,i)=>i);
    let cursor=0;
    async function worker(){
      while(true){
        while(state.paused && state.scanning) await new Promise(r=>setTimeout(r,180));
        if(!state.scanning) return;
        const local=cursor++;
        if(local>=targets.length) return;
        const index=targets[local];
        const item=list[index];
        const result=await validateUrl(item.url,true);
        list[index]={...item,...result};
        renderResults();
      }
    }
    await Promise.all(Array.from({length:Math.min(4,targets.length)},()=>worker()));
    state.scanning=false;state.paused=false;
    $("#pauseScanBtn").disabled=true;
    $("#pauseScanBtn").textContent=tr("পজ","Pause");
    $("#startScanBtn").disabled=false;
    const failed=list.filter(x=>x.status!=="VALID").length;
    setScanStatus("done",failed ? "স্ক্যান শেষ" : "সব পেজ সঠিক",failed ? "Completed" : "All valid");
    $("#saveHint").textContent=tr("সঠিক পেজ: ","Valid pages: ") + countText(list.filter(x=>x.status==="VALID").length) + tr("টি। সংরক্ষণ করতে পারেন।",". Ready to save.");
    renderResults();
  }
  async function startScan(){
    if(state.scanning) return;
    try{
      const list=buildScanList();
      state.scanResults=list.map(item=>({...item,status:"PENDING"}));
      renderResults();
      await runScan(state.scanResults);
    }catch(error){ showToast(error.message || tr("স্ক্যান শুরু করা যায়নি","Could not start scan"),"error"); }
  }
  function togglePause(){
    if(!state.scanning) return;
    state.paused=!state.paused;
    $("#pauseScanBtn").textContent=state.paused?tr("চালু","Resume"):tr("পজ","Pause");
    setScanStatus(state.paused?"":"running",state.paused?"বিরতিতে":"স্ক্যান চলছে",state.paused?"Paused":"Scanning");
  }
  async function retryFailed(){
    if(state.scanning) return;
    const failed=state.scanResults.map((x,i)=>({x,i})).filter(o=>o.x.status!=="VALID").map(o=>o.i);
    if(!failed.length) return;
    failed.forEach(i=>state.scanResults[i].status="PENDING");
    renderResults();
    await runScan(state.scanResults,failed);
  }
  async function saveScan(){
    if(state.scanning) return;
    const valid=state.scanResults.filter(x=>x.status==="VALID").map(x=>({url:x.url,pageNumber:x.pageNumber,status:x.status,width:x.width,height:x.height,byteSize:x.byteSize}));
    if(!valid.length){showToast(tr("সংরক্ষণের জন্য কোনো সঠিক পেজ নেই।","No valid pages to save."),"error");return;}
    const paper=paperById($("#paperSelect").value);
    const num=Number($("#chapterSelect").value);
    const id=chapterId(paper.id,num);
    const existing=await getChapter(id);
    const customTitle=$("#customTitle").value.trim();
    let pages=valid;
    if(state.scanMode==="merge" && existing){
      const map=new Map();
      (existing.pages||[]).forEach(p=>map.set(p.url,p));
      valid.forEach(p=>map.set(p.url,p));
      pages=Array.from(map.values());
    }
    pages.sort((a,b)=>a.pageNumber-b.pageNumber);
    const record={
      id:id,group:paper.group,paperId:paper.id,chapterNumber:num,
      customTitle:customTitle || (existing ? existing.customTitle : ""),
      pages:pages,updatedAt:Date.now(),createdAt:existing?existing.createdAt:Date.now()
    };
    await putChapter(record);
    showToast(tr("অধ্যায়ে ","Saved to ") + chapterTitle(record) + tr(" সংরক্ষিত হয়েছে।"," successfully."));
    renderDashboard();renderLibrary();
    $("#saveChapterBtn").disabled=true;
  }

  function escapeHtml(value){
    return String(value == null ? "" : value).replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  }
  async function renderDashboard(){
    try{
      const chapters=(await getAllChapters()).sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0));
      const totalPages=chapters.reduce((n,c)=>n+(c.pages||[]).length,0);
      const subjects=new Set(chapters.map(c=>c.group));
      $("#statChapters").textContent=countText(chapters.length);
      $("#statPages").textContent=countText(totalPages);
      $("#statSubjects").textContent=countText(subjects.size);
      const recent=$("#recentList");
      if(!chapters.length){
        recent.className="recent-list empty-state";
        recent.innerHTML='<span class="empty-icon">▤</span><strong>' + tr("এখনো কিছু সংরক্ষণ করা হয়নি","Nothing saved yet") + '</strong><p>' + tr("প্রথম পেজ লিংক স্ক্যান করে আপনার লাইব্রেরি তৈরি করুন।","Scan your first page link to start building your library.") + '</p>';
      }else{
        recent.className="recent-list";
        recent.innerHTML=chapters.slice(0,4).map(c=>{
          const p=paperById(c.paperId);
          return '<div class="recent-item"><span class="recent-mark">▤</span><div class="recent-info"><strong>' + escapeHtml(chapterTitle(c)) + '</strong><small>' + escapeHtml(paperTitle(p)) + ' · ' + countText((c.pages||[]).length) + ' ' + tr("পেজ","pages") + '</small></div><button class="recent-open" data-open-chapter="' + c.id + '">' + tr("খুলুন","Open") + ' →</button></div>';
        }).join("");
      }
    }catch(error){console.warn(error);}
  }
  async function renderLibrary(){
    const grid=$("#libraryGrid");
    if(!grid) return;
    try{
      const all=(await getAllChapters()).sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0));
      const q=$("#librarySearch").value.trim().toLowerCase();
      const filter=$("#libraryFilter").value;
      const items=all.filter(c=>{
        const p=paperById(c.paperId);
        const text=(chapterTitle(c)+" "+paperTitle(p)+" "+(c.paperId||"")).toLowerCase();
        return (filter==="all" || c.group===filter) && (!q || text.includes(q));
      });
      $("#libraryCount").textContent=countText(items.length) + " " + tr("অধ্যায়","chapters");
      if(!items.length){
        grid.className="library-grid empty-state";
        grid.innerHTML=all.length
          ? '<span class="empty-icon">⌕</span><strong>' + tr("কোনো অধ্যায় পাওয়া যায়নি","No matching chapters") + '</strong><p>' + tr("সার্চ বা ফিল্টার পরিবর্তন করুন।","Try changing the search or filter.") + '</p>'
          : '<span class="empty-icon">▤</span><strong>' + tr("আপনার লাইব্রেরি এখনো খালি","Your library is empty") + '</strong><p>' + tr("স্ক্যানার থেকে পেজ সংরক্ষণ করলে এখানে দেখতে পাবেন।","Save pages from the scanner and they will appear here.") + '</p><button class="primary-btn" data-go="scanner">＋ ' + tr("প্রথম স্ক্যান শুরু করুন","Start your first scan") + '</button>';
        return;
      }
      grid.className="library-grid";
      grid.innerHTML=items.map(c=>{
        const p=paperById(c.paperId);
        const symbol=c.group==="physics"?"∑":c.group==="chemistry"?"⚗":"⌬";
        return '<article class="chapter-card"><div class="chapter-top"><span class="chapter-symbol">' + symbol + '</span><button class="more-btn" title="' + tr("অধ্যায়ের বিবরণ","Chapter details") + '" data-open-chapter="' + c.id + '">···</button></div><h3>' + escapeHtml(chapterTitle(c)) + '</h3><p>' + escapeHtml(paperTitle(p)) + ' · ' + tr("অধ্যায় ","Chapter ") + countText(c.chapterNumber) + '</p><div class="chapter-meta"><span class="chapter-pages"><strong>' + countText((c.pages||[]).length) + '</strong>' + tr("পেজ লিংক","page links") + '</span><button class="open-chapter" data-open-chapter="' + c.id + '">' + tr("বিস্তারিত","View details") + ' →</button></div></article>';
      }).join("");
    }catch(error){grid.innerHTML='<div class="empty-state">' + escapeHtml(error.message) + '</div>';}
  }

  async function openChapter(id){
    const chapter=await getChapter(id);
    if(!chapter) return;
    state.currentChapter=chapter;
    $("#detailTitle").textContent=chapterTitle(chapter);
    $("#detailSubtitle").textContent=paperTitle(paperById(chapter.paperId)) + " · " + tr("অধ্যায় ","Chapter ") + countText(chapter.chapterNumber);
    $("#detailSearch").value="";
    renderDetailPages();
    $("#detailDialog").showModal();
  }
  function renderDetailPages(){
    const c=state.currentChapter;
    if(!c) return;
    const q=$("#detailSearch").value.trim().toLowerCase();
    const pages=(c.pages||[]).filter(p=>!q || p.url.toLowerCase().includes(q) || String(p.pageNumber).includes(q));
    $("#detailPageCount").textContent=countText(pages.length) + " / " + countText((c.pages||[]).length) + " " + tr("পেজ","pages");
    $("#detailPages").innerHTML=pages.length ? pages.map((p,index)=>'<div class="detail-page-row"><span>' + countText(p.pageNumber) + '</span><div class="detail-page-url"><a href="' + escapeHtml(p.url) + '" target="_blank" rel="noopener">' + escapeHtml(p.url) + '</a></div><button class="detail-page-remove" title="' + tr("লিংক সরান","Remove link") + '" data-remove-url="' + escapeHtml(p.url) + '">×</button></div>').join("") : '<div class="scan-placeholder"><strong>' + tr("কোনো পেজ পাওয়া যায়নি","No pages found") + '</strong></div>';
  }
  async function updateCurrentChapter(){
    if(!state.currentChapter) return;
    await putChapter(state.currentChapter);
    await renderLibrary();await renderDashboard();renderDetailPages();
  }
  async function copyAllUrls(){
    if(!state.currentChapter) return;
    const text=(state.currentChapter.pages||[]).slice().sort((a,b)=>a.pageNumber-b.pageNumber).map(p=>p.url).join("\n");
    await copyText(text);
    showToast(tr("সব URL কপি হয়েছে।","All URLs copied."));
  }
  async function copyText(value){
    try{ await navigator.clipboard.writeText(value); }
    catch(_){
      const ta=document.createElement("textarea");ta.value=value;document.body.appendChild(ta);ta.select();document.execCommand("copy");ta.remove();
    }
  }
  function downloadBlob(blob,filename){
    const url=URL.createObjectURL(blob);
    const a=document.createElement("a");a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  function safeFileName(value){
    return String(value||"Smart-Page-Library").replace(/[\\/:*?"<>|]+/g,"-").replace(/\s+/g,"-").slice(0,90);
  }
  function exportCurrentTxt(){
    if(!state.currentChapter) return;
    const text=(state.currentChapter.pages||[]).slice().sort((a,b)=>a.pageNumber-b.pageNumber).map(p=>p.url).join("\n");
    downloadBlob(new Blob([text],{type:"text/plain;charset=utf-8"}),safeFileName(chapterTitle(state.currentChapter))+".txt");
  }
  async function renameCurrent(){
    if(!state.currentChapter) return;
    const name=window.prompt(tr("নতুন অধ্যায়ের নাম লিখুন","Enter a new chapter title"),chapterTitle(state.currentChapter));
    if(name===null) return;
    state.currentChapter.customTitle=name.trim();
    await updateCurrentChapter();
    $("#detailTitle").textContent=chapterTitle(state.currentChapter);
    $("#detailSubtitle").textContent=paperTitle(paperById(state.currentChapter.paperId)) + " · " + tr("অধ্যায় ","Chapter ") + countText(state.currentChapter.chapterNumber);
    showToast(tr("অধ্যায়ের নাম পরিবর্তন হয়েছে।","Chapter title updated."));
  }
  async function deleteCurrent(){
    if(!state.currentChapter) return;
    if(!window.confirm(tr("এই অধ্যায় ও এর সব লিংক মুছে ফেলবেন?","Delete this chapter and all its links?"))) return;
    await deleteChapterRecord(state.currentChapter.id);
    $("#detailDialog").close();state.currentChapter=null;
    renderLibrary();renderDashboard();
    showToast(tr("অধ্যায় মুছে ফেলা হয়েছে।","Chapter deleted."));
  }
  async function removeDetailUrl(url){
    if(!state.currentChapter) return;
    state.currentChapter.pages=state.currentChapter.pages.filter(p=>p.url!==url);
    await updateCurrentChapter();
    showToast(tr("পেজ লিংক সরানো হয়েছে।","Page link removed."));
  }

  async function exportBackup(){
    const chapters=await getAllChapters();
    const payload={app:"Smart Page Library Web",schemaVersion:1,exportedAt:new Date().toISOString(),chapters:chapters};
    downloadBlob(new Blob([JSON.stringify(payload,null,2)],{type:"application/json"}),"Smart-Page-Library-backup-"+new Date().toISOString().slice(0,10)+".json");
    showToast(tr("ব্যাকআপ ডাউনলোড হয়েছে।","Backup downloaded."));
  }
  async function restoreBackup(file){
    try{
      const parsed=JSON.parse(await file.text());
      const rows=Array.isArray(parsed)?parsed:parsed.chapters;
      if(!Array.isArray(rows)) throw new Error(tr("ব্যাকআপ ফাইলের ফরম্যাট সঠিক নয়।","Invalid backup file format."));
      let saved=0;
      for(const row of rows){
        if(!row || !row.paperId || !Number.isInteger(Number(row.chapterNumber)) || !Array.isArray(row.pages)) continue;
        const paper=paperById(row.paperId);
        if(!paper) continue;
        const cleaned=row.pages.filter(p=>p && typeof p.url==="string" && safePublicUrl(p.url)).map(p=>({url:p.url,pageNumber:Number(p.pageNumber)||0,status:"VALID",width:Number(p.width)||0,height:Number(p.height)||0,byteSize:Number(p.byteSize)||0}));
        const chapter={id:chapterId(paper.id,Number(row.chapterNumber)),group:paper.group,paperId:paper.id,chapterNumber:Number(row.chapterNumber),customTitle:typeof row.customTitle==="string"?row.customTitle:"",pages:cleaned,updatedAt:Number(row.updatedAt)||Date.now(),createdAt:Number(row.createdAt)||Date.now()};
        const old=await getChapter(chapter.id);
        const merged=new Map();
        (old?old.pages:[]).forEach(p=>merged.set(p.url,p));
        cleaned.forEach(p=>merged.set(p.url,p));
        chapter.pages=Array.from(merged.values()).sort((a,b)=>a.pageNumber-b.pageNumber);
        await putChapter(chapter);saved++;
      }
      renderDashboard();renderLibrary();
      showToast(tr("ব্যাকআপ থেকে ","Restored ") + countText(saved) + tr("টি অধ্যায় পুনরুদ্ধার হয়েছে।"," chapters from backup."));
    }catch(error){showToast(error.message||tr("ব্যাকআপ পুনরুদ্ধার করা যায়নি।","Could not restore backup."),"error");}
    finally{$("#restoreFile").value="";}
  }

  async function getImageBlob(url){
    const response=await fetch(relayRequestUrl(url),{method:"GET",cache:"no-store"});
    if(!response.ok) throw new Error("HTTP " + response.status + " — " + url);
    return await response.blob();
  }
  async function blobToJpeg(blob){
    const objectUrl=URL.createObjectURL(blob);
    try{
      const image=new Image();
      image.decoding="async";
      image.src=objectUrl;
      if(image.decode) await image.decode();
      else await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;});
      const canvas=document.createElement("canvas");
      canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
      const ctx=canvas.getContext("2d",{alpha:false});
      ctx.fillStyle="#ffffff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0);
      return {data:canvas.toDataURL("image/jpeg",.92),width:canvas.width,height:canvas.height};
    }finally{URL.revokeObjectURL(objectUrl);}
  }
  async function makePdf(){
    const chapter=state.currentChapter;
    if(!chapter || !chapter.pages.length) return;
    if(!window.jspdf || !window.jspdf.jsPDF){showToast(tr("PDF লাইব্রেরি লোড হয়নি। ইন্টারনেট সংযোগ পরীক্ষা করুন।","PDF library did not load. Check your internet connection."),"error");return;}
    const dialog=$("#pdfDialog");
    $("#detailDialog").close();
    $("#pdfTitle").textContent=chapterTitle(chapter);
    $("#pdfLoading").hidden=false;
    $("#downloadPdfBtn").disabled=true;$("#printPdfBtn").disabled=true;
    if(state.pdfUrl){URL.revokeObjectURL(state.pdfUrl);state.pdfUrl=null;}
    $("#pdfFrame").removeAttribute("src");
    dialog.showModal();
    try{
      const {jsPDF}=window.jspdf;
      const mode=$("#pdfMode").value;
      let doc=null;
      const pages=chapter.pages.slice().sort((a,b)=>a.pageNumber-b.pageNumber);
      for(let i=0;i<pages.length;i++){
        const blob=await getImageBlob(pages[i].url);
        const converted=await blobToJpeg(blob);
        const data=converted.data;
        if(mode==="a4"){
          if(!doc) doc=new jsPDF({orientation:"portrait",unit:"mm",format:"a4",compress:true});
          else doc.addPage("a4","portrait");
          const pageW=210,pageH=297,maxW=190,maxH=277;
          const ratio=Math.min(maxW/converted.width,maxH/converted.height);
          const w=converted.width*ratio,h=converted.height*ratio;
          doc.addImage(data,"JPEG",(pageW-w)/2,(pageH-h)/2,w,h,undefined,"FAST");
        }else{
          const w=Math.max(30,converted.width*25.4/96);
          const h=Math.max(30,converted.height*25.4/96);
          if(!doc) doc=new jsPDF({orientation:"portrait",unit:"mm",format:[w,h],compress:true});
          else doc.addPage([w,h],"portrait");
          doc.addImage(data,"JPEG",0,0,w,h,undefined,"FAST");
        }
        $("#pdfLoading strong").textContent=tr("PDF তৈরি হচ্ছে... ","Generating PDF... ") + countText(i+1) + " / " + countText(pages.length);
      }
      if(!doc) throw new Error(tr("কোনো পেজ পাওয়া যায়নি।","No pages found."));
      doc.setProperties({title:chapterTitle(chapter),subject:"Smart Page Library",creator:"Smart Page Library Web"});
      state.pdfBlob=doc.output("blob");
      state.pdfFileName=safeFileName(chapterTitle(chapter))+".pdf";
      state.pdfUrl=URL.createObjectURL(state.pdfBlob);
      $("#pdfFrame").src=state.pdfUrl;
      $("#pdfLoading").hidden=true;
      $("#downloadPdfBtn").disabled=false;$("#printPdfBtn").disabled=false;
    }catch(error){
      $("#pdfLoading").hidden=false;
      $("#pdfLoading strong").textContent=tr("PDF তৈরি করা যায়নি","PDF generation failed");
      $("#pdfLoading span").textContent=error.message || tr("ইমেজ লোড করা যায়নি। Relay URL পরীক্ষা করুন।","Could not load an image. Check your relay URL.");
      showToast(tr("PDF তৈরি ব্যর্থ: ","PDF failed: ") + (error.message||""),"error");
    }
  }
  function downloadPdf(){
    if(!state.pdfBlob) return;
    downloadBlob(state.pdfBlob,state.pdfFileName);
  }
  function printPdf(){
    const frame=$("#pdfFrame");
    if(frame && frame.contentWindow) frame.contentWindow.print();
  }

  function loadSettings(){
    $("#relayUrl").value=localStorage.getItem("spl_relay")||"";
    $("#themeSwitch").setAttribute("aria-checked",state.dark?"true":"false");
    $("#languageChoices").querySelectorAll("button").forEach(btn=>btn.classList.toggle("selected",btn.dataset.language===state.lang));
  }
  function saveSettings(){
    const relay=$("#relayUrl").value.trim();
    if(relay){
      try{const u=new URL(relay);if(!["http:","https:"].includes(u.protocol)) throw new Error();}
      catch(_){showToast(tr("Relay URL সঠিক নয়।","Relay URL is invalid."),"error");return;}
    }
    localStorage.setItem("spl_relay",relay);
    showToast(tr("সেটিংস সংরক্ষিত হয়েছে।","Settings saved."));
  }
  async function testRelay(){
    const relay=$("#relayUrl").value.trim();
    const result=$("#relayTestResult");
    if(!relay){result.textContent=tr("Relay URL খালি আছে।","Relay URL is empty.");return;}
    result.textContent=tr("রিলে সংযোগ পরীক্ষা হচ্ছে...","Testing relay connection...");
    try{
      const base=relay+(relay.includes("?")?"&":"?")+"url="+encodeURIComponent("https://example.com/test.jpg");
      const response=await fetch(base,{method:"GET",cache:"no-store"});
      if(response.status===400 || response.status===403 || response.status===404 || response.status===422){
        result.textContent=tr("রিলে সাড়া দিচ্ছে (HTTP ","Relay responded (HTTP ") + response.status + "). " + tr("এখন allowlist ও CORS সেটিংস যাচাই করুন।","Now verify its allowlist and CORS settings.");
      }else if(response.ok){
        result.textContent=tr("রিলে সফলভাবে সাড়া দিয়েছে।","Relay responded successfully.");
      }else{
        result.textContent=tr("রিলে HTTP ","Relay HTTP ") + response.status + tr(" রেসপন্স দিয়েছে।"," response.");
      }
    }catch(error){
      result.textContent=tr("ব্রাউজার রিলেতে পৌঁছাতে পারেনি। CORS ও endpoint URL পরীক্ষা করুন।","Browser could not reach the relay. Check CORS and endpoint URL.");
    }
  }

  function bindEvents(){
    $$("[data-page]").forEach(btn=>btn.addEventListener("click",()=>openPage(btn.dataset.page)));
    $$("[data-page-link]").forEach(btn=>btn.addEventListener("click",e=>{e.preventDefault();openPage(btn.dataset.pageLink);}));
    $$("[data-go]").forEach(btn=>btn.addEventListener("click",()=>openPage(btn.dataset.go)));
    $("#mobileMenu").addEventListener("click",()=>{$("#sidebar").classList.add("open");$("#mobileOverlay").classList.add("visible");});
    $("#mobileOverlay").addEventListener("click",()=>{$("#sidebar").classList.remove("open");$("#mobileOverlay").classList.remove("visible");});
    $("#themeBtn").addEventListener("click",()=>setTheme(!state.dark));
    $("#themeSwitch").addEventListener("click",()=>setTheme(!state.dark));
    $("#languageBtn").addEventListener("click",()=>setLanguage(state.lang==="bn"?"en":"bn"));
    $("#languageChoices").addEventListener("click",e=>{const btn=e.target.closest("[data-language]");if(btn)setLanguage(btn.dataset.language);});
    $("#sourceUrl").addEventListener("input",detectSource);
    $("#detectBtn").addEventListener("click",detectSource);
    $("#paperSelect").addEventListener("change",renderChapterOptions);
    $("#saveMode").addEventListener("click",e=>{
      const btn=e.target.closest("[data-mode]");if(!btn)return;
      state.scanMode=btn.dataset.mode;
      $$("#saveMode button").forEach(b=>b.classList.toggle("selected",b===btn));
      $("#modeHint").textContent=state.scanMode==="merge"
        ? tr("মার্জ করলে আগের URL থাকবে; নতুন ও ডুপ্লিকেটমুক্ত URL যুক্ত হবে।","Merge keeps existing URLs and adds only new, unique links.")
        : tr("রিপ্লেস করলে নির্বাচিত অধ্যায়ের আগের সব URL নতুন যাচাইকৃত URL দিয়ে বদলে যাবে।","Replace overwrites all existing links in the selected chapter.");
    });
    $("#startScanBtn").addEventListener("click",startScan);
    $("#pauseScanBtn").addEventListener("click",togglePause);
    $("#retryFailedBtn").addEventListener("click",retryFailed);
    $("#saveChapterBtn").addEventListener("click",saveScan);
    $("#clearScanBtn").addEventListener("click",()=>{
      if(state.scanning)return;
      $("#sourceUrl").value="";$("#directUrls").value="";$("#startNumber").value="1";$("#pageCount").value="20";$("#customTitle").value="";
      state.scanResults=[];detectSource();renderResults();setScanStatus("","অপেক্ষমাণ","Waiting");
    });
    $("#librarySearch").addEventListener("input",renderLibrary);
    $("#libraryFilter").addEventListener("change",renderLibrary);
    $("#libraryGrid").addEventListener("click",e=>{
      const btn=e.target.closest("[data-open-chapter]");if(btn)openChapter(btn.dataset.openChapter);
      const go=e.target.closest("[data-go]");if(go)openPage(go.dataset.go);
    });
    $("#recentList").addEventListener("click",e=>{const btn=e.target.closest("[data-open-chapter]");if(btn)openChapter(btn.dataset.openChapter);});
    $$("[data-subject-filter]").forEach(btn=>btn.addEventListener("click",()=>{openPage("library");$("#libraryFilter").value=btn.dataset.subjectFilter;renderLibrary();}));
    $$("[data-close]").forEach(btn=>btn.addEventListener("click",()=>$("#"+btn.dataset.close).close()));
    $("#detailSearch").addEventListener("input",renderDetailPages);
    $("#detailPages").addEventListener("click",e=>{const btn=e.target.closest("[data-remove-url]");if(btn)removeDetailUrl(btn.dataset.removeUrl);});
    $("#copyChapterBtn").addEventListener("click",copyAllUrls);
    $("#exportTxtBtn").addEventListener("click",exportCurrentTxt);
    $("#renameChapterBtn").addEventListener("click",renameCurrent);
    $("#deleteChapterBtn").addEventListener("click",deleteCurrent);
    $("#makePdfBtn").addEventListener("click",makePdf);
    $("#pdfMode").addEventListener("change",()=>{if($("#pdfDialog").open && state.currentChapter){makePdf();}});
    $("#downloadPdfBtn").addEventListener("click",downloadPdf);
    $("#printPdfBtn").addEventListener("click",printPdf);
    $("#detailDialog").addEventListener("close",()=>{if(state.pdfUrl && !$("#pdfDialog").open){URL.revokeObjectURL(state.pdfUrl);state.pdfUrl=null;}});
    $("#pdfDialog").addEventListener("close",()=>{if(state.pdfUrl){URL.revokeObjectURL(state.pdfUrl);state.pdfUrl=null;}state.pdfBlob=null;});
    $("#exportBackupBtn").addEventListener("click",exportBackup);
    $("#settingsBackupBtn").addEventListener("click",exportBackup);
    $("#restoreFile").addEventListener("change",e=>{const file=e.target.files && e.target.files[0];if(file)restoreBackup(file);});
    $("#clearAllBtn").addEventListener("click",async()=>{
      if(!window.confirm(tr("এই ব্রাউজারে সংরক্ষিত সব অধ্যায় স্থায়ীভাবে মুছে ফেলবেন? আগে ব্যাকআপ নিন।","Permanently delete all chapters saved in this browser? Make a backup first.")))return;
      await clearAllRecords();renderDashboard();renderLibrary();showToast(tr("সব ডেটা মুছে ফেলা হয়েছে।","All data has been deleted."));
    });
    $("#saveSettingsBtn").addEventListener("click",saveSettings);
    $("#testRelayBtn").addEventListener("click",testRelay);
  }

  async function init(){
    setTheme(state.dark);
    initSelects();
    loadSettings();
    bindEvents();
    applyLanguage();
    detectSource();
    renderResults();
    try{ await openDatabase(); await renderDashboard(); await renderLibrary(); }
    catch(error){showToast(tr("এই ব্রাউজারে IndexedDB চালু নেই। আধুনিক ব্রাউজার ব্যবহার করুন।","IndexedDB is unavailable. Use a modern browser."),"error");}
    if("serviceWorker" in navigator){
      navigator.serviceWorker.register("./sw.js").catch(()=>{});
    }
  }
  document.addEventListener("DOMContentLoaded",init);
})();