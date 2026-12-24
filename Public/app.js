const $ = (id) => document.getElementById(id);
const state = {
  resumeText: "", analysis: null, jobs: [], saved: load("rma_saved", []),
  tracker: load("rma_tracker", {}), lastQuery: "", lastLocation: "", refreshTimer: null
};
function load(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function persist() {
  localStorage.setItem("rma_saved", JSON.stringify(state.saved));
  localStorage.setItem("rma_tracker", JSON.stringify(state.tracker));
}
function escapeHTML(value="") { return String(value).replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c])); }
function toast(message) { const el=$("toast"); el.textContent=message; el.classList.add("show"); setTimeout(()=>el.classList.remove("show"),2600); }
function showView(name) {
  document.querySelectorAll(".page").forEach(p=>p.classList.toggle("active",p.id===`view-${name}`));
  document.querySelectorAll(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.view===name));
  $("crumb").textContent=({overview:"Overview",analyzer:"Resume analyzer",jobs:"Find jobs",tracker:"Application tracker"})[name]||"Overview";
  $("sidebar").classList.remove("open");
  if(name==="tracker") renderTracker();
}
document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.view)));
$("mobileMenu").addEventListener("click",()=>$("sidebar").classList.toggle("open"));
$("refreshAll").addEventListener("click",()=>state.lastQuery?searchJobs(state.lastQuery,state.lastLocation,true):toast("Search for a role first."));
$("resumeText").addEventListener("input",e=>{ $("charCount").textContent=`${e.target.value.length.toLocaleString()} characters`; state.resumeText=e.target.value; });

async function extractFile(file) {
  if(file.size>8*1024*1024) throw new Error("Please choose a file smaller than 8 MB.");
  const ext=file.name.split(".").pop().toLowerCase();
  if(ext==="txt") return await file.text();
  if(ext==="docx") {
    if(!window.mammoth) throw new Error("DOCX reader did not load. Check your internet connection.");
    const result=await mammoth.extractRawText({arrayBuffer:await file.arrayBuffer()});
    return result.value;
  }
  if(ext==="pdf") {
    if(!window.pdfjsLib) throw new Error("PDF reader did not load. Check your internet connection.");
    pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    const pdf=await pdfjsLib.getDocument({data:await file.arrayBuffer()}).promise;
    let text="";
    for(let i=1;i<=pdf.numPages;i++){const page=await pdf.getPage(i);const content=await page.getTextContent();text+=content.items.map(x=>x.str).join(" ")+"\n";}
    return text;
  }
  throw new Error("Unsupported file type. Use PDF, DOCX or TXT.");
}
$("resumeFile").addEventListener("change",async e=>{
  const file=e.target.files[0]; if(!file)return;
  $("fileName").textContent=`Reading ${file.name}…`;
  try{$("resumeText").value=await extractFile(file);$("resumeText").dispatchEvent(new Event("input"));$("fileName").textContent=`✓ ${file.name}`;toast("Resume text extracted.");}
  catch(err){$("fileName").textContent="Could not read file";toast(err.message);}
});
const dz=$("dropzone");
["dragenter","dragover"].forEach(type=>dz.addEventListener(type,e=>{e.preventDefault();dz.classList.add("dragover");}));
["dragleave","drop"].forEach(type=>dz.addEventListener(type,e=>{e.preventDefault();dz.classList.remove("dragover");}));
dz.addEventListener("drop",e=>{const file=e.dataTransfer.files[0];if(file){$("resumeFile").files=e.dataTransfer.files;$("resumeFile").dispatchEvent(new Event("change"));}});

$("analyzeButton").addEventListener("click",async()=>{
  const resumeText=$("resumeText").value.trim();
  if(resumeText.length<80){toast("Add a resume with at least 80 characters first.");return;}
  const btn=$("analyzeButton");btn.disabled=true;btn.textContent="✧ Analyzing your resume…";
  try{
    const res=await fetch("/api/analyze",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({resumeText,jobDescription:$("jobDescription").value})});
    const data=await res.json();if(!res.ok)throw new Error(data.error||"Analysis failed.");
    state.analysis=data;renderAnalysis(data);updateStats();toast("Your resume analysis is ready.");
  }catch(err){toast(err.message);}
  finally{btn.disabled=false;btn.innerHTML="<span>✧</span> Analyze my resume";}
});
function renderAnalysis(a){
  const skills=(arr,missing=false)=>arr.length?arr.map(x=>`<span class="chip ${missing?"missing":""}">${escapeHTML(x)}</span>`).join(""):'<span class="muted">No items identified.</span>';
  const improvements=a.improvements.map(i=>`<div class="improvement"><span class="priority">${escapeHTML(i.priority||"Tip")}</span><strong>${escapeHTML(i.title)}</strong><p>${escapeHTML(i.detail)}</p></div>`).join("");
  $("analysisPanel").innerHTML=`<div class="analysis-result">
    <div class="result-top"><div class="score-block"><div class="score-circle" style="--score:${a.matchScore*3.6}deg"><strong>${a.matchScore}</strong></div><div class="score-meta"><small>YOUR MATCH SCORE</small><strong>${escapeHTML(a.bestFitRole||"Best-fit role")}</strong><small>${escapeHTML(a.experienceLevel||"Career profile")}</small></div></div><span class="score-label">AI insight</span></div>
    <p class="analysis-summary">${escapeHTML(a.summary||"Analysis completed.")}</p>
    <div class="result-section"><h3>What stands out</h3><div class="skill-chips">${skills(a.strengths)}</div></div>
    <div class="result-section"><h3>Skills aligned with the role</h3><div class="skill-chips">${skills(a.matchedSkills)}</div></div>
    <div class="result-section"><h3>Skills or evidence to strengthen</h3><div class="skill-chips">${skills(a.missingSkills,true)}</div></div>
    <div class="result-section"><h3>Your top improvements</h3>${improvements||'<p class="analysis-summary">No improvements returned.</p>'}</div>
    ${a.keywords?.length?`<div class="result-section"><h3>Useful keywords</h3><div class="skill-chips">${skills(a.keywords)}</div></div>`:""}
  </div>`;
  $("previewScore").textContent=a.matchScore;$("previewRole").textContent=a.bestFitRole||"Your resume profile";
  $("previewSummary").textContent=a.summary||"Your resume analysis is ready.";
  $("previewScore").parentElement.parentElement.style.background=`conic-gradient(#7969e8 ${a.matchScore*3.6}deg,#e8e5fb 0deg)`;
  $("statScore").textContent=a.matchScore;$("scoreSuffix").textContent="/100";$("scoreFoot").textContent="Based on your latest analysis";
}

$("quickSearchForm").addEventListener("submit",e=>{e.preventDefault();$("jobQuery").value=$("quickQuery").value;$("jobLocation").value=$("quickLocation").value;showView("jobs");searchJobs($("quickQuery").value,$("quickLocation").value);});
$("jobSearchForm").addEventListener("submit",e=>{e.preventDefault();searchJobs($("jobQuery").value,$("jobLocation").value);});
async function searchJobs(query,location,quiet=false){
  query=(query||"").trim();location=(location||"").trim();
  if(!query){toast("Enter a role or keyword.");return;}
  state.lastQuery=query;state.lastLocation=location;
  if(!quiet){$("jobResults").innerHTML='<div class="large-empty"><div class="empty-icon">◌</div><h2>Finding relevant opportunities…</h2><p>Searching job listings for your role and location.</p></div>';}
  $("jobResultLabel").textContent=`Searching ${query} · ${location||"Any location"}`;
  try{
    const res=await fetch("/api/jobs",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({query,location,limit:Number($("jobLimit").value||20)})});
    const data=await res.json();if(!res.ok)throw new Error(data.error||"Job search failed.");
    state.jobs=data.jobs||[];renderJobs();updateStats();
    $("jobResultLabel").textContent=`${state.jobs.length} listings · Updated ${new Date(data.fetchedAt).toLocaleTimeString()}`;
    $("jobNavCount").textContent=state.jobs.length;
    if(!quiet)toast(`${state.jobs.length} job listings found.`);
  }catch(err){if(!quiet)$("jobResults").innerHTML=`<div class="large-empty"><h2>Could not load job listings</h2><p>${escapeHTML(err.message)}</p></div>`;else toast(err.message);}
}
function renderJobs(){
  if(!state.jobs.length){$("jobResults").innerHTML='<div class="large-empty"><div class="empty-icon">⌕</div><h2>No listings returned</h2><p>Try a broader role or nearby location.</p></div>';return;}
  $("jobResults").innerHTML=state.jobs.map(j=>{
    const isSaved=state.saved.some(s=>s.id===j.id);
    return `<article class="job-card"><div><h3>${escapeHTML(j.title)}</h3><div class="job-company">${escapeHTML(j.company)}</div><div class="job-meta"><span>⌖ ${escapeHTML(j.location)}</span>${j.postedAt?`<span>◷ ${escapeHTML(j.postedAt)}</span>`:""}${j.salary?`<span>◈ ${escapeHTML(j.salary)}</span>`:""}</div>${j.description?`<p class="job-description">${escapeHTML(j.description)}</p>`:""}${j.url?`<a class="job-link" href="${escapeHTML(j.url)}" target="_blank" rel="noopener noreferrer">View original listing ↗</a>`:""}</div><div class="job-actions"><button class="small-button ${isSaved?"saved":""}" data-save="${escapeHTML(j.id)}">${isSaved?"✓ Saved":"+ Save"}</button></div></article>`;
  }).join("");
  $("jobResults").querySelectorAll("[data-save]").forEach(b=>b.addEventListener("click",()=>toggleSave(b.dataset.save)));
}
function toggleSave(id){
  const job=state.jobs.find(j=>j.id===id);if(!job)return;
  if(state.saved.some(j=>j.id===id)){state.saved=state.saved.filter(j=>j.id!==id);delete state.tracker[id];toast("Removed from saved jobs.");}
  else{state.saved.unshift(job);state.tracker[id]="Saved";toast("Job saved to your tracker.");}
  persist();renderJobs();renderTracker();renderRecent();updateStats();
}
function renderTracker(){
  const stages=["Saved","Applied","Interview"];
  stages.forEach(stage=>{
    const list=state.saved.filter(j=>(state.tracker[j.id]||"Saved")===stage);
    const target=$(stage.toLowerCase()+"Column");
    $(stage.toLowerCase()+"Count").textContent=list.length;
    target.innerHTML=list.length?list.map(j=>`<article class="tracker-card"><strong>${escapeHTML(j.title)}</strong><small>${escapeHTML(j.company)} · ${escapeHTML(j.location)}</small><div class="move-row"><select data-stage="${escapeHTML(j.id)}">${stages.map(s=>`<option ${s===stage?"selected":""}>${s}</option>`).join("")}</select>${j.url?`<a href="${escapeHTML(j.url)}" target="_blank" rel="noopener">Open ↗</a>`:""}</div></article>`).join(""):'<div class="column-empty">Nothing here yet</div>';
    target.querySelectorAll("[data-stage]").forEach(sel=>sel.addEventListener("change",()=>{state.tracker[sel.dataset.stage]=sel.value;persist();renderTracker();updateStats();}));
  });
}
function renderRecent(){
  const items=state.saved.slice(0,3);
  $("recentJobs").className=items.length?"recent-list":"recent-list empty-state";
  $("recentJobs").innerHTML=items.length?items.map(j=>`<article class="job-card"><div><h3>${escapeHTML(j.title)}</h3><div class="job-company">${escapeHTML(j.company)} · ${escapeHTML(j.location)}</div></div><span class="score-label">${escapeHTML(state.tracker[j.id]||"Saved")}</span></article>`).join(""):'<div class="empty-icon">⌕</div><strong>Your next opportunity will show up here</strong><p>Search for a role and save listings to build your pipeline.</p>';
}
function updateStats(){
  $("statSaved").textContent=state.saved.length;
  $("statApplied").textContent=state.saved.filter(j=>["Applied","Interview"].includes(state.tracker[j.id])).length;
  $("statJobs").textContent=state.jobs.length;
  $("jobNavCount").textContent=state.jobs.length;
  if(state.analysis){$("statScore").textContent=state.analysis.matchScore;$("scoreSuffix").textContent="/100";}
  renderRecent();
}
$("autoRefresh").addEventListener("change",e=>{
  clearInterval(state.refreshTimer);state.refreshTimer=null;
  if(e.target.checked&&state.lastQuery){
    state.refreshTimer=setInterval(()=>searchJobs(state.lastQuery,state.lastLocation,true),600000);
    $("refreshStatus").innerHTML="<i></i> Auto-refresh active";$("refreshStatus").classList.add("active");toast("Auto-refresh enabled for every 10 minutes.");
  }else{
    if(e.target.checked&&!state.lastQuery){e.target.checked=false;toast("Run a job search before enabling auto-refresh.");}
    $("refreshStatus").innerHTML="<i></i> Auto-refresh off";$("refreshStatus").classList.remove("active");
  }
});
async function detectLocation(inputId){
  if(!navigator.geolocation){toast("Location detection is not supported by this browser.");return;}
  toast("Requesting your location…");
  navigator.geolocation.getCurrentPosition(async pos=>{
    try{
      const {latitude,longitude}=pos.coords;
      const r=await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}`);
      const d=await r.json();const a=d.address||{};
      const label=[a.city||a.town||a.suburb||a.village,a.state,a.country].filter(Boolean).join(", ");
      if(label)$(inputId).value=label;else $(inputId).value=`${latitude.toFixed(3)}, ${longitude.toFixed(3)}`;
      toast("Location updated.");
    }catch{$(inputId).value=`${pos.coords.latitude.toFixed(3)}, ${pos.coords.longitude.toFixed(3)}`;toast("Coordinates added as location.");}
  },()=>toast("Location permission was not granted."),{enableHighAccuracy:false,timeout:10000});
}
$("detectLocation").addEventListener("click",()=>detectLocation("quickLocation"));
$("detectLocationJobs").addEventListener("click",()=>detectLocation("jobLocation"));
updateStats();renderTracker();renderRecent();
