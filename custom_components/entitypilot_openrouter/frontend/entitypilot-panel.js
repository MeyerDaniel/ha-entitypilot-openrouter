import {helpHref,helpTarget,helpLinkHTML,HELP_CSS,REPO_URL} from './help-links.js?v=3.3.15';
import {compatibilityReport,compatibilityExplanation} from './compatibility-manager.js?v=3.3.15';
/* EntityPilot 3.3.15 native Home Assistant application. No Lovelace resource or YAML required. */
import './operational-components.js?v=3.3.15';
import './configuration-studio.js?v=3.3.15';
import './agent-evaluation.js?v=3.3.15';
import './openrouter-accounts.js?v=3.3.15';

const ROOT = '/entitypilot';
const ENTITYPILOT_LOGS = '/config/logs?integration=entitypilot_openrouter';
const PAGES = [
  ['overview','Overview','▦'],
  ['console','Agent Console','◉'],
  ['run-history','Execution History','◷'],
  ['evaluation','Agent Evaluation','◈'],
  ['accounts','OpenRouter Accounts','＄'],
  ['studio','Configuration Studio','⚙'],
  ['about','About','ⓘ'],
];
const esc = value => String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const formatted = value => JSON.stringify(value??{},null,2);
const json = raw => JSON.parse(raw);
const date = raw => raw ? new Date(raw).toLocaleString() : '—';

class EntityPilotApplication extends HTMLElement {
  constructor() {
    super();this.attachShadow({mode:'open'});this._page='overview';this._mounted=false;
    this._narrow=false;this._hass=null;this._jobs=[];this._jobsBusy=false;this._jobsLastFetch=0;this._jobsTimer=null;this._showJobHistory=false;this._jobsOpen=false;this._toastJobId=null;this._toastUntil=0;this._jobsChanged=()=>this._loadJobs(true);this._headerMenuOpen=false;this._headerMenuOutside=event=>{if(!this.shadowRoot.contains(event.composedPath()[0]))this._closeHeaderMenu();};this._headerMenuKey=event=>{if(event.key==='Escape')this._closeHeaderMenu(true);};this._infoLoaded=false;this._aboutTab='info';this._panelSettingsLoaded=false;this._panelSettingsBusy=false;this._panelSettingsFeedback='';this._panelAdminOnly=true;this._panelShowSidebar=true;this._backendCoreVersion=null;this._compatSelection=null;this._compatRechecks=0;this._route=()=>this._switch(this._routePage());
  }
  set narrow(value){this._narrow=Boolean(value);this.classList.toggle('compact',this._narrow);}
  set hass(value){this._hass=value;if(value?.user?.is_admin===false){if(!this._mounted)this._mountPublic();else this._loadPublic();return;}if(!this._mounted)this._mount();if(!this._infoLoaded)this._loadInfo();this._cards?.forEach(card=>card.hass=value);if(this._studio)this._studio.hass=value;if(this._accounts)this._accounts.hass=value;if(this._evaluation)this._evaluation.hass=value;if(this.isConnected)this._loadJobs();const coreVersion=value?.config?.version;if(coreVersion!==this._lastCoreVersion){this._lastCoreVersion=coreVersion;this._renderCompatibility();}}
  set panel(value){this._panel=value;}
  connectedCallback(){if(this._hass?.user?.is_admin===false){if(!this._mounted)this._mountPublic();this._loadPublic();return;}if(this._hass&&!this._mounted)this._mount();window.addEventListener('location-changed',this._route);window.addEventListener('popstate',this._route);document.addEventListener('pointerdown',this._headerMenuOutside);document.addEventListener('keydown',this._headerMenuKey);window.addEventListener('entitypilot-job-started',this._jobsChanged);if(!this._jobsTimer)this._jobsTimer=setInterval(()=>this._loadJobs(),3000);this._loadJobs();if(this._navObserver){const nav=this.shadowRoot.querySelector('nav');if(nav)this._navObserver.observe(nav);}}
  disconnectedCallback(){window.removeEventListener('location-changed',this._route);window.removeEventListener('popstate',this._route);document.removeEventListener('pointerdown',this._headerMenuOutside);document.removeEventListener('keydown',this._headerMenuKey);window.removeEventListener('entitypilot-job-started',this._jobsChanged);if(this._jobsTimer)clearInterval(this._jobsTimer);this._jobsTimer=null;this._navObserver?.disconnect();}
  async _loadInfo(){
    if(!this._hass?.callWS||this._infoLoaded)return;
    this._infoLoaded=true;
    try{
      const info=await this._hass.callWS({type:'entitypilot_openrouter/studio/info'});
      this._backendCoreVersion=typeof info?.homeassistant_core_version==='string'?info.homeassistant_core_version:null;
      if(info?.version){
        const version=`v${info.version}`;
        const header=this.shadowRoot.getElementById('brand-subtitle');
        const about=this.shadowRoot.getElementById('installed-version');
        if(header)header.textContent=`OpenRouter · Agent Management (${version})`;
        if(about)about.textContent=version;
      }
      this._renderCompatibility();
    }catch(_){this._infoLoaded=false;this._renderCompatibility();}
  }
  _mountPublic(){
    this._mounted=true;
    this.shadowRoot.innerHTML=`<style>
      ${HELP_CSS}
      :host{display:block;color:var(--primary-text-color);font:inherit;padding:24px}
      h1{font-size:24px;margin:0 0 8px}h2{font-size:17px;margin:0 0 14px}
      .hint{color:var(--secondary-text-color);line-height:1.6}
      .card{background:var(--ha-card-background,var(--card-background-color));border:1px solid var(--divider-color);border-radius:12px;padding:22px;margin-top:16px}
      .agent-row{display:flex;justify-content:space-between;gap:12px;padding:12px 0;border-top:1px solid var(--divider-color)}
      .agent-row span{color:var(--secondary-text-color)}
    </style><h1>EntityPilot</h1><p class="hint">Read-only agent overview · ${helpLinkHTML('main','overview','User guide')}</p>
    <section class="card"><h2>Agents</h2><div id="public-agents" role="status">Loading…</div></section>
    <section class="card"><p class="hint">Agent execution, approval, history, evaluation, and configuration are available to Home Assistant administrators only.</p></section>`;
    void this._loadPublic();
  }
  async _loadPublic(){
    const container=this.shadowRoot.getElementById('public-agents');
    if(!container||!this._hass?.callWS||this._publicBusy||Date.now()-(this._publicLastFetch||0)<10000)return;
    this._publicLastFetch=Date.now();this._publicBusy=true;
    try{
      const result=await this._hass.callWS({type:'entitypilot_openrouter/panel/public_overview'});
      container.replaceChildren();
      for(const agent of result.agents||[]){
        const row=document.createElement('div');row.className='agent-row';
        const name=document.createElement('strong');name.textContent=agent.name;
        const status=document.createElement('span');status.textContent=agent.status;
        row.append(name,status);container.appendChild(row);
      }
      if(!container.childNodes.length)container.textContent='No configured agents';
    }catch(error){container.textContent='Read-only overview unavailable. Ask an administrator to check dashboard access.';}
    finally{this._publicBusy=false;}
  }
  /** Version information is diagnostic, not a substitute for testing a native component. */
  _renderCompatibility(){
    const card=this.shadowRoot.getElementById('compatibility-card');
    if(!card)return;
    const report=compatibilityReport(this._hass,this.shadowRoot,{backendCoreVersion:this._backendCoreVersion});
    const profile=report.profile;
    const checkedAt = new Date().toLocaleTimeString();
    const statusButton=(id,label)=>`<button type="button" class="compat-result" data-compat-detail="${esc(id)}"
      aria-expanded="${this._compatSelection===id?'true':'false'}" aria-controls="compat-detail"
      title="Inspect ${esc(label)} diagnostic">${esc(label)} <span aria-hidden="true">ⓘ</span></button>`;
    const componentRows=report.components.map(component=>{
      const state=component.mode==='fallback'?'Fallback · Not Registered':
        component.mode==='native_active'?'Native · In Use':'Native Available · Not Mounted';
      return `<tr><td>${esc(component.label)}</td><td>${statusButton(component.id,state)}</td></tr>`;
    }).join('');
    const detail=compatibilityExplanation(report,this._compatSelection);
    card.innerHTML=`<div class="compat-heading"><div><strong>Home Assistant Frontend Compatibility</strong><p>Version-aware diagnostics and native component availability.</p></div><button id="compat-recheck" type="button">Recheck Components</button></div>
      <p class="compat-checked" role="status">${this._compatRechecks?'Rechecked':'Checked'} at ${esc(checkedAt)} · Select any status to see what was checked.</p>
      <table class="compat-table"><tbody>
      <tr><td>Home Assistant Core Version</td><td>${statusButton('version',report.coreVersion)}</td></tr>
      <tr><td>EntityPilot UI Profile</td><td>${statusButton('profile',profile.label)}</td></tr>
      <tr><td>Recommended UI Baseline</td><td>${statusButton('baseline',`${report.recommendedBaseline} (not an enforced minimum)`)}</td></tr>
      ${report.versionMismatch?`<tr><td>Version Discrepancy</td><td>${statusButton('mismatch',`Frontend: ${report.frontendCoreVersion}; Backend: ${report.backendCoreVersion}`)}</td></tr>`:''}
      ${componentRows}</tbody></table>
      <div class="compat-detail" id="compat-detail" role="region" aria-label="Diagnostic explanation" ${detail?'':'hidden'}>
        ${detail?`<strong>${esc(detail.title)}</strong><p>${esc(detail.detail)}</p><p class="compat-caution">${esc(detail.caution)}</p>`:''}
      </div>
      <p class="compat-note">${esc(profile.message)}</p>
      <p class="compat-note">Native Available means the frontend element is registered, not that it has been certified on this Home Assistant release. A missing component falls back to the standard control. No real-release compatibility matrix has yet been certified for this build.</p>`;
    card.querySelector('#compat-recheck')?.addEventListener('click',()=>{
      this._compatRechecks++;
      this._renderCompatibility();
    });
    card.querySelectorAll('[data-compat-detail]').forEach(button=>button.addEventListener('click',()=>{
      const id=button.dataset.compatDetail;
      this._compatSelection=this._compatSelection===id?null:id;
      this._renderCompatibility();
      if(this._compatSelection)card.querySelector('[data-compat-detail="'+id+'"]')?.focus();
    }));
  }
  _selectAboutTab(tab){
    if(!['info','documentation','configuration','logs'].includes(tab))tab='info';
    this._aboutTab=tab;
    this.shadowRoot.querySelectorAll('[data-about-tab]').forEach(button=>{
      const active=button.dataset.aboutTab===tab;
      button.classList.toggle('active',active);
      button.setAttribute('aria-selected',String(active));
      button.tabIndex=active?0:-1;
    });
    this.shadowRoot.querySelectorAll('[data-about-panel]').forEach(panel=>{
      panel.hidden=panel.dataset.aboutPanel!==tab;
    });
    if(tab==='info')this._renderCompatibility();
    if(tab==='configuration')void this._loadPanelSettings();
  }
  async _loadPanelSettings(){
    if(this._panelSettingsLoaded||this._panelSettingsBusy||!this._hass?.callWS)return;
    this._panelSettingsBusy=true;this._renderPanelConfiguration();
    try{
      const result=await this._hass.callWS({type:'entitypilot_openrouter/panel/settings'});
      this._panelAdminOnly=result.administrator_only!==false;
      this._panelShowSidebar=result.show_in_sidebar!==false;
      this._panelSettingsLoaded=true;this._panelSettingsFeedback='';
    }catch(error){this._panelSettingsFeedback=`Unable to load dashboard settings: ${String(error?.message||error)}`;}
    finally{this._panelSettingsBusy=false;this._renderPanelConfiguration();}
  }
  async _updatePanelSetting(setting,value){
    if(this._panelSettingsBusy||!this._panelSettingsLoaded)return;
    this._panelSettingsBusy=true;this._panelSettingsFeedback='';this._renderPanelConfiguration();
    try{
      const result=await this._hass.callWS({type:'entitypilot_openrouter/panel/settings/update',[setting]:value});
      this._panelAdminOnly=result.administrator_only!==false;
      this._panelShowSidebar=result.show_in_sidebar!==false;
      this._panelSettingsFeedback='Dashboard setting saved.';
    }catch(error){this._panelSettingsFeedback=`Could not save dashboard setting: ${String(error?.message||error)}`;}
    finally{this._panelSettingsBusy=false;this._renderPanelConfiguration();}
  }
  _renderPanelConfiguration(){
    const host=this.shadowRoot.getElementById('about-panel-settings');if(!host)return;
    const disabled=!this._panelSettingsLoaded||this._panelSettingsBusy?'disabled':'';
    host.innerHTML=`<div class="about-setting"><div><strong>Show in sidebar</strong><p>Show the EntityPilot shortcut in the Home Assistant sidebar. The panel URL remains accessible when hidden.</p></div><label class="about-switch"><input type="checkbox" id="about-sidebar" aria-label="Show in sidebar" ${this._panelShowSidebar?'checked':''} ${disabled}><span class="about-slider" aria-hidden="true"></span></label></div>
      <div class="about-setting"><div><strong>Administrator-only dashboard</strong><p>Restrict EntityPilot to administrators. When disabled, other Home Assistant users see only a limited read-only agent overview; sensitive operations remain administrator-only.</p></div><label class="about-switch"><input type="checkbox" id="about-admin-only" aria-label="Administrator-only dashboard" ${this._panelAdminOnly?'checked':''} ${disabled}><span class="about-slider" aria-hidden="true"></span></label></div>
      <p class="about-feedback" role="status">${esc(this._panelSettingsFeedback||(!this._panelSettingsLoaded?'Loading panel settings…':'Changes take effect immediately and are saved across restarts.'))}</p>`;
    host.querySelector('#about-sidebar')?.addEventListener('change',e=>void this._updatePanelSetting('show_in_sidebar',e.target.checked));
    host.querySelector('#about-admin-only')?.addEventListener('change',e=>void this._updatePanelSetting('administrator_only',e.target.checked));
  }
  _mountAbout(){
    const host=this.shadowRoot.getElementById('page-about');
    const tabs=[['info','Info'],['documentation','Documentation'],['configuration','Configuration'],['logs','Logs']];
    const nav=document.createElement('div');nav.className='about-tabs';nav.setAttribute('role','tablist');nav.setAttribute('aria-label','About EntityPilot sections');
    for(const [key,title] of tabs){
      const button=document.createElement('button');button.type='button';button.id=`about-tab-${key}`;button.dataset.aboutTab=key;button.setAttribute('role','tab');button.setAttribute('aria-controls',`about-${key}`);button.textContent=title;
      button.addEventListener('click',()=>this._selectAboutTab(key));nav.appendChild(button);
    }
    nav.addEventListener('keydown',event=>{
      if(!['ArrowRight','ArrowLeft','Home','End'].includes(event.key))return;
      const buttons=[...nav.querySelectorAll('[role=tab]')];const index=buttons.indexOf(this.shadowRoot.activeElement);if(index<0)return;
      event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;
      buttons[next].focus();this._selectAboutTab(buttons[next].dataset.aboutTab);
    });
    host.appendChild(nav);
    for(const [key] of tabs){const section=document.createElement('section');section.className='about-subpage';section.id=`about-${key}`;section.dataset.aboutPanel=key;section.setAttribute('role','tabpanel');section.setAttribute('aria-labelledby',`about-tab-${key}`);section.hidden=true;host.appendChild(section);}
    this.shadowRoot.getElementById('about-info').innerHTML=`<div class="about-info-grid">
      <section class="version-card"><div class="about-eyebrow">HOME ASSISTANT · CUSTOM INTEGRATION</div><h2>About EntityPilot</h2><p>EntityPilot connects Home Assistant with OpenRouter for configurable AI agents, validated actions, controlled approvals, and transparent execution history.</p>
      <p>Use Agent Console for live runs and approvals; Execution History to inspect archived requests; and Agent Evaluation for read-only backtesting and comparisons. Configuration Studio manages the settings of individual agents.</p>
      <div class="about-version"><span>Installed version</span><strong id="installed-version">Loading…</strong></div>
      <div class="about-version"><span>Provider</span><strong>OpenRouter</strong></div>
      </section><section class="version-card" id="compatibility-card" aria-label="Home Assistant compatibility"></section></div>`;
    this.shadowRoot.getElementById('about-documentation').innerHTML=`<div class="version-card about-docs"><h2>Documentation</h2><p>EntityPilot keeps agent configuration, execution, approval, and evaluation records in Home Assistant.</p>
      <h3>Getting started</h3><p>Create an agent in Configuration Studio, choose an OpenRouter model, add context entities, define the response schema and action policy, then validate and save.</p>
      <h3>Running and reviewing</h3><p>Start agents in Agent Console. Runs continue as background tasks. Review proposed changes and approve them where required. Execution History contains prior runs and diagnostics.</p>
      <h3>Agent Evaluation</h3><p>Backtesting replays archived inputs and compares the original response with a new candidate response. No Home Assistant actions are executed during a backtest.</p>
      <div class="about-doc-link"><a href="${REPO_URL}" target="_blank" rel="noopener noreferrer">Source on GitHub</a> · ${helpLinkHTML('main','overview','User guide')} · ${helpLinkHTML('studio','general','Getting started')} · ${helpLinkHTML('main','console','Operations')} · ${helpLinkHTML('fields','privacy','Privacy and security')}</div></div>`;
    this.shadowRoot.getElementById('about-configuration').innerHTML=`<div class="version-card about-config"><h2>Dashboard Configuration</h2><p>Integration-wide Home Assistant panel settings. These do not change an agent's model, prompt, action policy or approval permissions.</p><div id="about-panel-settings"></div></div>`;
    this.shadowRoot.getElementById('about-logs').innerHTML=`<div class="version-card about-logs"><h2>EntityPilot System Logs</h2><p>Open Home Assistant's native system log viewer, with the EntityPilot integration already selected. Use Home Assistant's filters and download options for troubleshooting.</p><p class="about-log-path"><code>/config/logs?integration=entitypilot_openrouter</code></p><a id="about-open-logs" class="about-action-link" href="/config/logs?integration=entitypilot_openrouter">Open EntityPilot logs ↗</a></div>`;
    this.shadowRoot.getElementById('about-open-logs').addEventListener('click',event=>this._openLogs(event));
    this._renderPanelConfiguration();this._selectAboutTab(this._aboutTab);
  }
  async _loadJobs(force=false){
    if(this._hass?.user?.is_admin===false)return;
    if(!this._hass?.callWS||this._jobsBusy||!this.isConnected)return;
    if(!force&&Date.now()-this._jobsLastFetch<2500)return;
    this._jobsLastFetch=Date.now();this._jobsBusy=true;
    try{const data=await this._hass.callWS({type:'entitypilot_openrouter/jobs/list'});const next=data.jobs||[];
      for(const job of next){const old=this._jobs.find(previous=>previous.id===job.id);
        const justFinished=old&&['accepted','running'].includes(old.status)&&!['accepted','running'].includes(job.status);
        const recentlyFinished=Date.now()-Date.parse(job.finished_at||'')<12000;
        if((justFinished||(!this._jobs.length&&recentlyFinished))&&job.result_id){this._toastJobId=job.id;this._toastUntil=Date.now()+12000;}
      }
      this._jobs=next;this._renderJobs();}
    catch(_){/* The page remains usable if jobs are unavailable. */}
    finally{this._jobsBusy=false;}
  }
  _openJob(job){
    // A run that needs human review belongs in Agent Console, not Run History.
    const isAgent=job.kind==='agent';
    const needsReview=isAgent&&job.approval_required===true;
    const isActive=['running','accepted'].includes(job.status);
    const page=isAgent?(needsReview||isActive?'console':'run-history'):'evaluation';
    const params=new URLSearchParams({entitypilot_agent:job.agent_id});
    if(job.result_id){
      if(page==='run-history')params.set('entitypilot_run',job.result_id);
      else if(page==='evaluation')params.set('entitypilot_evaluation',job.result_id);
      else if(needsReview)params.set('entitypilot_review','pending');
    }
    this._jobsOpen=false;this._toastUntil=0;
    history.pushState(null,'',`${ROOT}/${page}?${params.toString()}`);
    window.dispatchEvent(new Event('location-changed'));
    this._renderJobs();
    if(needsReview){
      // Once the Console selection has updated, bring the review controls into view.
      setTimeout(()=>this.shadowRoot.querySelector('#page-console entitypilot-review-card')?.scrollIntoView({behavior:'smooth',block:'start'}),400);
    }
  }
  _renderJobs(){
    const node=this.shadowRoot.getElementById('job-status');if(!node)return;
    const active=job=>['running','accepted'].includes(job.status);
    const recent=job=>job.finished_at&&Date.now()-Date.parse(job.finished_at)<75000;
    const running=this._jobs.filter(active), fresh=this._jobs.filter(job=>!active(job)&&recent(job));
    const list=this._showJobHistory?this._jobs.slice(0,15):[...running,...fresh];
    const activeCount=running.length;
    const directory=this._hass?.states?.['sensor.entitypilot_openrouter_directory']?.attributes?.assistants||{};
    const nameOf=job=>directory[job.agent_id]?.name||job.agent_id.slice(0,12);
    const kindOf=job=>job.kind==='agent'?'Agent run':job.kind==='comparison'?'Configuration comparison':job.kind==='backtest'?'Backtest':'Shadow evaluation';
    const canJump=job=>active(job)||recent(job);
    const pct=job=>Math.round(Math.min(job.completed||0,Math.max(1,job.total||1))/Math.max(1,job.total||1)*100);
    const completedText=job=>job.approval_required?'Approval required':job.status==='completed'?'Completed':job.status;
    const toast=this._toastUntil>Date.now()?this._jobs.find(j=>j.id===this._toastJobId):null;
    const toastHtml=toast&&toast.result_id?`<div class="job-toast" role="status"><span>${esc(nameOf(toast))} · ${esc(completedText(toast))}</span><button id="job-toast-jump" type="button">${toast.approval_required?'Review approval':'View result'}</button><button id="job-toast-dismiss" type="button" title="Dismiss notification" aria-label="Dismiss notification">×</button></div>`:'';
    const markup=`${toastHtml}<button type="button" id="job-toggle" class="job-trigger" aria-expanded="${this._jobsOpen}" aria-controls="job-panel" title="Open background tasks">
       <span class="job-symbol" aria-hidden="true">${activeCount?'◌':'✓'}</span><span>Tasks · ${activeCount} running</span>${activeCount?`<span class="job-mini-progress" title="${activeCount} active job(s)"></span>`:''}</button>
       <div class="job-panel" id="job-panel" role="region" aria-label="Background tasks detail" ${this._jobsOpen?'':'hidden'}>
         <div class="job-head"><strong>Background Tasks</strong><div><span>${activeCount} active</span><button id="job-close" type="button" aria-label="Close task details">×</button></div></div>
         ${list.length?list.map(job=>{
           const units=job.progress_unit==='steps'?'steps':'cases';
           const progress=active(job)?`<div class="job-progress-label">${job.completed||0}/${job.total||1} ${units} · ${pct(job)}% · Milestone progress</div><progress value="${Math.min(job.completed||0,job.total||1)}" max="${job.total||1}" aria-label="${esc(kindOf(job))} ${pct(job)} percent complete"></progress>`:'';
           return `<div class="job-row"><div class="job-name"><strong>${esc(nameOf(job))}</strong><span>${esc(kindOf(job))} · ${esc(completedText(job))}</span><small>${esc(job.stage||'')}</small>${progress}${job.reason?`<small>${esc(job.reason)}</small>`:''}</div>
             ${canJump(job)?`<button type="button" class="job-jump" data-job-id="${esc(job.id)}">${active(job)?'Show task':job.approval_required?'Review approval':job.result_id?'View result':'Details'}</button>`:''}</div>`;
         }).join(''):'<p class="job-empty">No running or recently completed tasks.</p>'}
         <div class="job-foot"><small>Steps indicate completed stages, not remaining time. Waiting for OpenRouter can take longer.</small><button id="job-history-toggle" type="button">${this._showJobHistory?'Recent activity':'History'}</button></div>
       </div>`;
    if(node.innerHTML===markup)return;
    node.hidden=false;node.innerHTML=markup;
    node.querySelector('#job-toggle')?.addEventListener('click',()=>{this._jobsOpen=!this._jobsOpen;this._renderJobs();});
    node.querySelector('#job-close')?.addEventListener('click',()=>{this._jobsOpen=false;this._renderJobs();});
    node.querySelector('#job-history-toggle')?.addEventListener('click',()=>{this._showJobHistory=!this._showJobHistory;this._renderJobs();});
    node.querySelector('#job-toast-jump')?.addEventListener('click',()=>{if(toast)this._openJob(toast);});
    node.querySelector('#job-toast-dismiss')?.addEventListener('click',()=>{this._toastUntil=0;this._renderJobs();});
    node.querySelectorAll('[data-job-id]').forEach(btn=>btn.addEventListener('click',()=>{const job=this._jobs.find(j=>j.id===btn.dataset.jobId);if(job)this._openJob(job);}));
  }
  _closeHeaderMenu(restoreFocus=false){
    this._headerMenuOpen=false;
    const menu=this.shadowRoot.getElementById('header-menu');
    const toggle=this.shadowRoot.getElementById('header-more');
    if(menu)menu.hidden=true;
    if(toggle)toggle.setAttribute('aria-expanded','false');
    if(restoreFocus)toggle?.focus();
  }
  _openLogs(event){
    // Native HA Logs page, not a custom log viewer or a filter emulation.
    // Allow browser modified clicks to open a new tab normally.
    if(event&&(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||event.button!==0))return;
    event?.preventDefault();
    this._closeHeaderMenu();
    history.pushState(null,'',ENTITYPILOT_LOGS);
    window.dispatchEvent(new Event('location-changed'));
  }
  _routePage(){const matched=location.pathname.match(/\/entitypilot(?:\/([^/?]+))?/);return PAGES.some(x=>x[0]===matched?.[1])?matched[1]:'overview';}
  _switch(page){this._page=page;for(const [id] of PAGES){const section=this.shadowRoot.getElementById('page-'+id);if(section)section.hidden=id!==page;}
    for(const btn of this.shadowRoot.querySelectorAll('[data-page]')){const selected=btn.dataset.page===page;btn.classList.toggle('active',selected);btn.setAttribute('aria-current',selected?'page':'false');btn.setAttribute('aria-selected',String(selected));btn.tabIndex=selected?0:-1;}
    this.shadowRoot.getElementById('current-title').textContent=PAGES.find(x=>x[0]===page)?.[1]||'EntityPilot';
    const help=this.shadowRoot.getElementById('context-help');
    if(help)help.innerHTML=helpLinkHTML('main',page,'Help');
    if(page==='studio'){
      const linked=new URLSearchParams(window.location.search).get('entitypilot_agent');
      if(linked&&this._studio){this._studio._agentId=linked;this._studio._loaded=false;}
      this._studio?.loadIfNeeded();
    }
    if(page==='evaluation')void this._evaluation?.openLinkedTarget();
    if(page==='accounts')void this._accounts?.loadIfNeeded();
    if(page==='console'||page==='run-history')this._cards?.forEach(card=>{if(card.tagName?.toLowerCase()==='entitypilot-controls-card')card._render();});
    // The traces card is persistent across tabs. Explicitly reload a newly
    // deep-linked run even when that agent was selected previously.
    if(page==='run-history'&&new URLSearchParams(window.location.search).has('entitypilot_run')){
      this._cards?.forEach(card=>{if(card.tagName?.toLowerCase()==='entitypilot-traces-card'){
        card._selected='';void card._load(true);
      }});
    }
    if(page==='about')this._selectAboutTab(this._aboutTab);
  }
  _go(page){const target=ROOT+'/'+page;if(location.pathname!==target){history.pushState(null,'',target);window.dispatchEvent(new Event('location-changed'));}else this._switch(page);}
  _card(tag,config={},host){const item=document.createElement(tag);item.setConfig(config);item.hass=this._hass;host.appendChild(item);this._cards.push(item);}
  _mount(){if(this._mounted)return;this._mounted=true;this._cards=[];
    this.shadowRoot.innerHTML=`<style>
      ${HELP_CSS}
      :host{display:block;min-height:100%;color:var(--primary-text-color);background:var(--primary-background-color);font-family:var(--paper-font-body1_-_font-family,Roboto,Arial,sans-serif)}
      *{box-sizing:border-box} .shell{max-width:1560px;margin:auto;padding:0 24px 42px}
      .header{position:relative;z-index:70;padding:25px 0 18px;display:flex;align-items:center;gap:16px;justify-content:space-between;flex-wrap:wrap}
      .header-actions{display:flex;align-items:center;gap:8px;margin-left:auto}.header-menu-wrap{position:relative}
      .header-more{display:flex;align-items:center;justify-content:center;border:0;border-radius:50%;height:42px;width:42px;background:transparent;color:var(--primary-text-color);cursor:pointer}
      .header-more:hover,.header-more[aria-expanded=true]{background:var(--secondary-background-color,var(--card-background-color))}
      .header-more:focus-visible,.header-menu a:focus-visible{outline:2px solid var(--primary-color);outline-offset:2px}
      .header-menu{position:absolute;right:0;top:calc(100% + 5px);z-index:100;min-width:200px;border:1px solid var(--divider-color);border-radius:12px;padding:5px;background:var(--ha-card-background,var(--card-background-color,#242424));box-shadow:0 10px 28px #0008}
      .header-menu[hidden]{display:none!important}.header-menu a{display:flex;gap:10px;align-items:center;color:var(--primary-text-color);padding:11px 12px;border-radius:8px;text-decoration:none;font-size:14px;white-space:nowrap}
      .header-menu a:hover{background:var(--secondary-background-color,var(--card-background-color))}
      .header-menu ha-icon,.header-more ha-icon{--mdc-icon-size:22px;width:22px;height:22px}
      .brand{display:flex;align-items:center;gap:12px}.brand-mark{border-radius:12px;border:1px solid var(--divider-color);background:var(--secondary-background-color,var(--card-background-color));color:var(--primary-text-color);padding:12px;font-size:25px}
      h1{font-size:25px;margin:0;font-weight:760}.sub{color:var(--secondary-text-color,#a8acb6);font-size:13px;margin-top:4px}
      nav{position:sticky;top:0;z-index:60;display:flex;gap:5px;flex-wrap:nowrap;align-items:stretch;overflow-x:auto;overflow-y:hidden;scrollbar-width:thin;border-bottom:1px solid var(--divider-color);padding:8px 0 0;margin:0 0 20px;background:var(--primary-background-color,#0c0c10);box-shadow:none;isolation:isolate}
      nav button{flex:0 0 auto;white-space:nowrap;min-height:47px;border:0;border-bottom:3px solid transparent;background:transparent;color:var(--secondary-text-color,#b4b6bf);padding:11px 16px 10px;font-size:14px;font-weight:550;border-radius:0;cursor:pointer;font-family:inherit;transition:color .13s,border-color .13s,background .13s}
      nav button.active{color:var(--primary-color);border-bottom-color:var(--primary-color);font-weight:750;background:var(--secondary-background-color,var(--card-background-color))}
      nav button:hover{background:var(--secondary-background-color,var(--card-background-color));color:var(--primary-text-color,#fff)}nav button.active:hover{background:var(--secondary-background-color,var(--card-background-color))}nav button:focus-visible{outline:2px solid var(--primary-color);outline-offset:-4px}
      /* IntelliJ-style compact activity indicator with expandable status tray. */
      .job-box{position:fixed;right:22px;bottom:calc(18px + env(safe-area-inset-bottom,0px));z-index:80;max-width:calc(100vw - 24px);color:var(--primary-text-color);font-size:13px}
      .job-trigger{display:flex;align-items:center;gap:8px;min-height:39px;border:1px solid var(--divider-color);border-radius:99px;padding:8px 13px;background:var(--ha-card-background,var(--card-background-color,#222));color:inherit;box-shadow:0 4px 20px #0005;font:inherit;font-weight:600;cursor:pointer}
      .job-trigger:focus-visible,.job-box button:focus-visible{outline:2px solid var(--primary-color);outline-offset:2px}
      .job-symbol{font-size:18px;color:var(--primary-color)}.job-mini-progress{width:7px;height:7px;background:var(--primary-color);border-radius:100%;animation:job-pulse 1.5s infinite ease-in-out}@keyframes job-pulse{50%{opacity:.25}}
      .job-panel{position:absolute;bottom:calc(100% + 9px);right:0;width:min(470px,calc(100vw - 24px));max-height:min(67vh,550px);overflow-y:auto;background:var(--ha-card-background,var(--card-background-color,#222));border:1px solid var(--divider-color);border-radius:12px;box-shadow:0 12px 35px #0008;padding:12px 16px}
      .job-panel[hidden]{display:none!important}.job-head{display:flex;align-items:center;justify-content:space-between;gap:9px;padding-bottom:9px}.job-head>div{display:flex;gap:6px;align-items:center;color:var(--secondary-text-color)}
      .job-row{border-top:1px solid var(--divider-color);padding:12px 0;display:flex;align-items:center;gap:10px}.job-name{display:grid;gap:3px;min-width:0;flex:1;font-size:13px}.job-name span,.job-name small,.job-progress-label{color:var(--secondary-text-color);overflow-wrap:anywhere}.job-name small{font-size:11px}.job-name progress{display:block;width:100%;height:8px;accent-color:var(--primary-color);margin-top:4px}.job-progress-label{font-size:11px;margin-top:4px}
      .job-box button:not(.job-trigger){border:1px solid var(--divider-color);border-radius:7px;background:var(--secondary-background-color,var(--card-background-color));color:inherit;padding:6px 9px;cursor:pointer;font:inherit}.job-jump{flex:0 0 auto;white-space:nowrap;font-size:12px!important}
      .job-foot{display:flex;justify-content:space-between;align-items:center;gap:12px;border-top:1px solid var(--divider-color);padding-top:10px}.job-foot small{color:var(--secondary-text-color);line-height:1.4}.job-toast{position:absolute;bottom:calc(100% + 10px);right:0;width:min(420px,calc(100vw - 24px));max-width:calc(100vw - 24px);display:flex;align-items:center;gap:8px;background:var(--ha-card-background,var(--card-background-color,#222));border:1px solid var(--divider-color);border-radius:10px;padding:10px 12px;box-shadow:0 4px 18px #0007}.job-toast span{flex:1 1 auto;min-width:0;overflow-wrap:break-word;word-break:normal;line-height:1.4}.job-toast button{flex:0 0 auto;white-space:nowrap}
      .job-box:has(.job-panel:not([hidden])) .job-toast{bottom:calc(100% + min(67vh,550px) + 16px);display:none}
      .job-empty{font-size:13px;color:var(--secondary-text-color);margin:8px 0 12px}
      @media(max-width:600px){.job-box{right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px))}.job-panel{max-height:65vh}}
      section[hidden]{display:none!important}.page{display:grid;gap:17px;align-content:start}.two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:17px}
      .section-title{font-size:19px;font-weight:730;margin:15px 0 0;padding:0 2px}.wide{min-width:0}
      .view-heading{padding:2px 1px 5px;display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex-wrap:wrap}
      .version-card{border:1px solid var(--divider-color);background:var(--ha-card-background,var(--card-background-color,#1e222b));border-radius:11px;padding:18px;line-height:1.6}
      #installed-version{font-size:26px;font-weight:750;color:var(--primary-text-color);margin-top:6px}.version-card p{color:var(--secondary-text-color,#b8bec9);margin:8px 0 0}
      .compat-heading{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}.compat-heading p{margin:5px 0}.compat-heading button{background:var(--primary-color);color:var(--text-primary-color,#fff);border:0;border-radius:8px;padding:9px 12px;cursor:pointer}.compat-heading button:focus-visible{outline:2px solid var(--primary-color);outline-offset:2px}
      .compat-table{width:100%;border-collapse:collapse;margin-top:14px;font-size:13px}.compat-table td{padding:9px 10px;border-bottom:1px solid var(--divider-color);overflow-wrap:anywhere}.compat-table td:first-child{color:var(--secondary-text-color);width:42%}.compat-note{font-size:12px;line-height:1.6}
      .compat-result{display:inline-flex;align-items:center;gap:8px;max-width:100%;text-align:left;white-space:normal;overflow-wrap:anywhere;background:transparent;border:1px solid transparent;border-radius:7px;color:var(--primary-color);padding:5px 7px;cursor:pointer;font:inherit;line-height:1.5}
      .compat-result:hover,.compat-result[aria-expanded=true]{background:var(--secondary-background-color,var(--card-background-color));border-color:var(--divider-color)}.compat-result:focus-visible{outline:2px solid var(--primary-color);outline-offset:2px}
      .compat-checked{font-size:12px;margin:10px 0 0;color:var(--secondary-text-color)}
      .compat-detail{margin-top:12px;border:1px solid var(--divider-color);border-left:3px solid var(--primary-color);border-radius:9px;padding:13px 16px;background:var(--secondary-background-color,var(--card-background-color));font-size:13px;line-height:1.55}
      .compat-detail p{margin:6px 0 0}.compat-detail .compat-caution{color:var(--secondary-text-color)}.compat-detail[hidden]{display:none!important}
      .about-tabs{display:flex;gap:5px;background:var(--ha-card-background,var(--card-background-color));border:1px solid var(--divider-color);border-radius:13px;padding:7px;overflow-x:auto;max-width:100%}
      .about-tabs button{flex:0 0 auto;appearance:none;border:0;border-bottom:3px solid transparent;background:var(--secondary-background-color,#282828);padding:13px 19px;font:inherit;font-weight:700;color:var(--primary-text-color);cursor:pointer;white-space:nowrap}
      .about-tabs button.active{border-bottom-color:var(--primary-color);color:var(--primary-color)}.about-tabs button:focus-visible{outline:2px solid var(--primary-color);outline-offset:-2px}
      .about-subpage{min-width:0}.about-subpage[hidden]{display:none!important}.about-info-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:17px;align-items:start}
      .about-info-grid>*{min-width:0}.about-subpage h2{font-size:20px;font-weight:700;margin:0 0 12px}.about-subpage h3{font-size:16px;margin:18px 0 6px}.about-eyebrow{color:var(--secondary-text-color);font-size:12px;letter-spacing:.06em;margin-bottom:10px}
      .about-version{display:flex;align-items:center;justify-content:space-between;gap:10px;border-top:1px solid var(--divider-color);margin-top:13px;padding-top:13px}.about-version span{color:var(--secondary-text-color)}.about-version #installed-version{font-size:20px;margin:0}
      .about-docs,.about-config,.about-logs{max-width:100%}.about-docs p,.about-config p,.about-logs p{line-height:1.6}.about-doc-link{margin-top:20px}.about-doc-link a,.about-action-link{color:var(--primary-color)}.about-action-link{display:inline-block;border:1px solid var(--primary-color);border-radius:8px;padding:10px 14px;text-decoration:none;font-weight:700}.about-action-link:hover{background:var(--secondary-background-color)}
      .about-log-path{overflow-wrap:anywhere}.about-log-path code{font-size:12px}.about-setting{display:flex;gap:18px;justify-content:space-between;align-items:center;padding:18px 0;border-bottom:1px solid var(--divider-color)}.about-setting>div{min-width:0;flex:1}.about-setting p{margin:5px 0 0;font-size:13px}
      .about-switch{position:relative;display:inline-block;width:49px;height:28px;flex:0 0 49px}.about-switch input{opacity:0;width:100%;height:100%;margin:0;position:absolute;z-index:2;cursor:pointer}.about-slider{position:absolute;inset:0;border-radius:20px;background:var(--disabled-text-color,#666);border:1px solid var(--divider-color);transition:background .15s;pointer-events:none}.about-slider:before{content:'';position:absolute;left:3px;top:3px;width:20px;height:20px;border-radius:50%;background:var(--primary-background-color,#fff);transition:transform .15s}.about-switch input:checked+.about-slider{background:var(--primary-color)}.about-switch input:checked+.about-slider:before{transform:translateX(21px)}.about-switch input:focus-visible+.about-slider{outline:2px solid var(--primary-color);outline-offset:3px}.about-switch input:disabled{cursor:wait}.about-switch input:disabled+.about-slider{opacity:.55}.about-feedback{font-size:12px;min-height:1.5em;color:var(--secondary-text-color)}
      @media(max-width:800px){.about-info-grid{grid-template-columns:minmax(0,1fr)}.about-tabs button{padding:12px}}
      .view-heading h2{font-size:22px;line-height:1.35;font-weight:750;margin:0 0 5px}
      .view-heading p{margin:0;color:var(--secondary-text-color,#a8acb6);font-size:13px;line-height:1.55}
      .view-heading .view-symbol{display:inline-flex;border:1px solid var(--divider-color,#39404c);padding:8px 10px;border-radius:10px;color:var(--primary-color)}
      .view-heading .view-copy{flex:1;min-width:240px}
      @media(max-width:900px){.shell{padding:0 12px 30px}.header{padding:16px 0}.two{grid-template-columns:1fr}nav button{padding:11px 12px;font-size:13px}}
    </style><div class="shell"><header class="header"><div class="brand"><span class="brand-mark">✦</span><div><h1>EntityPilot</h1><div class="sub" id="brand-subtitle">OpenRouter · Agent Management</div></div></div><div class="header-actions"><div id="current-title" class="sub"></div><div id="context-help"></div><div class="header-menu-wrap"><button type="button" class="header-more" id="header-more" aria-label="More options" aria-haspopup="menu" aria-expanded="false" aria-controls="header-menu" title="More options"><ha-icon icon="mdi:dots-vertical" aria-hidden="true"></ha-icon></button><div id="header-menu" class="header-menu" role="menu" hidden><a id="entitypilot-logs" role="menuitem" href="/config/logs?integration=entitypilot_openrouter"><ha-icon icon="mdi:text-box-search-outline" aria-hidden="true"></ha-icon> EntityPilot logs</a></div></div></div></header><nav role="tablist" aria-label="EntityPilot pages"></nav><div id="job-status" class="job-box" role="region" aria-label="EntityPilot task status" hidden></div><main id="pages"></main></div>`;
    this.shadowRoot.getElementById('header-more').addEventListener('click',()=>{
      this._headerMenuOpen=!this._headerMenuOpen;
      this.shadowRoot.getElementById('header-menu').hidden=!this._headerMenuOpen;
      this.shadowRoot.getElementById('header-more').setAttribute('aria-expanded',String(this._headerMenuOpen));
      if(this._headerMenuOpen)this.shadowRoot.getElementById('entitypilot-logs').focus();
    });
    this.shadowRoot.getElementById('entitypilot-logs').addEventListener('click',event=>this._openLogs(event));
    const nav=this.shadowRoot.querySelector('nav');const pages=this.shadowRoot.getElementById('pages');
    for(const [id,title,icon] of PAGES){const btn=document.createElement('button');btn.dataset.page=id;btn.id='nav-'+id;btn.setAttribute('role','tab');btn.setAttribute('aria-controls','page-'+id);btn.textContent=`${icon}  ${title}`;btn.addEventListener('click',()=>this._go(id));nav.appendChild(btn);
      const section=document.createElement('section');section.id='page-'+id;section.className='page';section.setAttribute('role','tabpanel');section.setAttribute('aria-labelledby','nav-'+id);section.hidden=true;pages.appendChild(section);}
    nav.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
      const tabs=[...nav.querySelectorAll('[role="tab"]')],current=tabs.indexOf(this.shadowRoot.activeElement);if(current<0)return;
      event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(current+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
      tabs[next].focus();this._go(tabs[next].dataset.page);
    });
    if(typeof ResizeObserver!=='undefined'){this._navObserver=new ResizeObserver(()=>{this.style.setProperty('--ep-nav-height',Math.ceil(nav.getBoundingClientRect().height)+'px');});this._navObserver.observe(nav);}
    const add=(page,tag,config={})=>this._card(tag,config,this.shadowRoot.getElementById('page-'+page));
    add('overview','entitypilot-banner-card',{variant:'overview'});
    add('overview','entitypilot-pending-reviews-card');add('overview','entitypilot-latest-executions-card');
    const viewHeading=(page,title,description,symbol)=>{const area=this.shadowRoot.getElementById('page-'+page);const heading=document.createElement('div');heading.className='view-heading';heading.innerHTML=`${symbol?`<span class="view-symbol" aria-hidden="true">${symbol}</span>`:''}<div class="view-copy"><h2>${title}</h2><p>${description}</p></div>`;area.appendChild(heading);};
    viewHeading('console','Agent Console','Run analyses and review agent status, decisions and responses.','');
    add('console','entitypilot-controls-card',{app_mode:true});add('console','entitypilot-overview-card');
    const group=document.createElement('div');group.className='wide';this.shadowRoot.getElementById('page-console').appendChild(group);this._card('entitypilot-review-card',{},group);add('console','entitypilot-audit-card');
    viewHeading('run-history','Execution History','Inspect past executions, recorded approvals and request details.','');
    add('run-history','entitypilot-controls-card',{selection_only:true,app_mode:true});add('run-history','entitypilot-traces-card');
    viewHeading('evaluation','Agent Evaluation','Backtest historical situations, compare configurations, verify action outcomes, and run shadow evaluations.','');
    this._evaluation=document.createElement('entitypilot-agent-evaluation');this._evaluation.hass=this._hass;this.shadowRoot.getElementById('page-evaluation').appendChild(this._evaluation);
    viewHeading('accounts','OpenRouter Accounts','Inspect API key health, spending limits and agents sharing each credential.','');
    this._accounts=document.createElement('entitypilot-openrouter-accounts');this._accounts.hass=this._hass;this.shadowRoot.getElementById('page-accounts').appendChild(this._accounts);
    this._studio=document.createElement('entitypilot-configuration-studio');this._studio.hass=this._hass;this.shadowRoot.getElementById('page-studio').appendChild(this._studio);
    this._mountAbout();
    if(this._hass&&!this._infoLoaded)void this._loadInfo();
    this._switch(this._routePage());this._loadJobs();
  }
}

if (!customElements.get('entitypilot-application')) customElements.define('entitypilot-application',EntityPilotApplication);
