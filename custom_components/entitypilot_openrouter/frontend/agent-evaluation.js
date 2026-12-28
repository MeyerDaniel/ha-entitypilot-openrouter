/* EntityPilot 3.3.11 Agent Evaluation.
 * Evaluation never invokes the normal ask/decide/service execution API.
 * HA WebSocket commands require an administrator and enforce read-only replay.
 */
import {confirmWithHass} from './ha-confirm-v2.js';
import {enhanceFormControls,enhanceButtons,nativeAvailable} from './native-ui-adapter.js?v=3.3.15';
const DOMAIN='entitypilot_openrouter';
const escapeHTML=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const stamp=value=>value?new Date(value).toLocaleString():'—';
const fmt=value=>value===null||value===undefined?'—':typeof value==='number'?value.toLocaleString():String(value);
const safeJSON=value=>escapeHTML(JSON.stringify(value??{},null,2));

class EntityPilotEvaluation extends HTMLElement {
  constructor(){super();this.attachShadow({mode:'open'});this._hass=null;this._loaded=false;this._loading=false;this._busy=false;this._agents=[];this._agent='';this._tab='backtest';this._data={};this._detail=null;this._status='';this._error='';this._period='7';this._limit=6;this._source='archive';this._interval=30;this._candidate='active';this._candidateId='';this._baseline='archived';this._baselineId='';this._rev=[];this._drafts=[];this._shadowSource='active';this._shadowId='';this._dependencyReport=null;this._caseIndex=null;}
  set hass(value){this._hass=value;if(this.isConnected&&!this._loaded)this.loadIfNeeded();}
  connectedCallback(){this.render();if(this._hass&&!this._loaded)this.loadIfNeeded();}
  async openLinkedTarget(){
    const params=new URLSearchParams(window.location.search);
    const agent=params.get('entitypilot_agent'),evaluationId=params.get('entitypilot_evaluation');
    if(!agent)return;
    if(!this._loaded){await this.loadIfNeeded();}
    if(!this._agents.some(item=>item.agent_id===agent))return;
    if(this._agent!==agent){this._agent=agent;await this.loadAgent();}
    if(evaluationId){
      try{this._detail=await this.ws('evaluation/detail',{agent_id:agent,evaluation_id:evaluationId});
          this._error='';}catch(err){this._error=String(err?.message||err);}
    }
    this.render();
  }
  async ws(type,payload={}){if(!this._hass?.callWS)throw new Error('Home Assistant is not ready');return this._hass.callWS({type:`${DOMAIN}/${type}`,...payload});}
  async loadIfNeeded(){if(this._loaded||this._loading||!this._hass)return;this._loading=true;this.render();try{const agents=await this.ws('studio/agents');this._agents=agents.agents||[];if(!this._agents.some(x=>x.agent_id===this._agent))this._agent=this._agents.find(x=>x.agent_id===new URLSearchParams(window.location.search).get('entitypilot_agent'))?.agent_id||this._agents[0]?.agent_id||'';this._loaded=true;await this.loadAgent();}catch(error){this._error=String(error?.message||error);}finally{this._loading=false;this.render();}}
  async loadAgent(){if(!this._agent)return;this._data=await this.ws('evaluation/list',{agent_id:this._agent});const [studio,drafts]=await Promise.all([this.ws('studio/get',{agent_id:this._agent}),this.ws('studio/drafts',{agent_id:this._agent})]);this._rev=studio.revisions||[];this._dependencyReport=await this.ws('studio/prompt_dependencies',{prompt:studio.configuration?.prompt||'',state_entities:studio.configuration?.state_entities||[],history_entities:studio.configuration?.history_entities||[]});this._drafts=drafts.drafts||[];this._shadowSource=this._data.shadow?.candidate_source||'active';this._shadowId=this._data.shadow?.candidate_id||'';this._detail=null;this._caseIndex=null;this._status='';this._error='';}
  selectedCases(){const days=Number(this._period);const cutoff=Date.now()-days*86400000;const matching=(this._data.available_runs||[]).filter(item=>item.started_at&&new Date(item.started_at).getTime()>=cutoff);return matching.slice(0,this._limit).map(item=>item.id);}
  choices(source){const options=source==='revision'?this._rev.map(v=>({id:v.revision_id,label:`Revision ${v.revision_no} · ${stamp(v.created_at)}`})):source==='draft'?this._drafts.map(v=>({id:v.draft_id,label:`Draft · ${stamp(v.updated_at)}`})):[];return options;}
  sourcePicker(id,source,ref,includeArchived=false){const options=[...(includeArchived?[['archived','Recorded Original']]:[]),['active','Active Configuration'],['revision','Historical Revision'],['draft','Saved Draft']];const refs=this.choices(source);return `<div class="source"><label><span>${id==='candidate'?'Candidate Configuration':'Reference Configuration'}</span><select data-source="${id}">${options.map(([v,name])=>`<option value="${v}" ${v===source?'selected':''}>${name}</option>`).join('')}</select></label>${(source==='revision'||source==='draft')?`<label><span>Choose ${source==='revision'?'Revision':'Draft'}</span><select data-source-ref="${id}"><option value="">Select…</option>${refs.map(item=>`<option value="${escapeHTML(item.id)}" ${item.id===ref?'selected':''}>${escapeHTML(item.label)}</option>`).join('')}</select></label>`:''}</div>`;}
  proposalBreakdown(diff){
    if(!diff?.available)return '<p class="hint">Concrete action comparison unavailable: the archived reference or candidate could not be validated with its own policy.</p>';
    const rows=[
      ...(diff.changed||[]).map(x=>({kind:'Changed',before:x.reference,after:x.candidate})),
      ...(diff.added||[]).map(x=>({kind:'Added',after:x})),
      ...(diff.removed||[]).map(x=>({kind:'Removed',before:x})),
      ...(diff.unchanged||[]).map(x=>({kind:'Identical',before:x,after:x})),
    ];
    const actionValue=a=>a?.kind==='template'?{action:a.rendered_action?.action,target:a.rendered_action?.target,data:a.rendered_action?.data}:a?.to;
    const renderValue=a=>a==null?'—':escapeHTML(JSON.stringify(actionValue(a))??'—');
    return `<p class="hint">Action comparison: ${escapeHTML(diff.changed?.length??0)} changed, ${escapeHTML(diff.added?.length??0)} added, ${escapeHTML(diff.removed?.length??0)} removed, ${escapeHTML(diff.unchanged?.length??0)} identical. Proposed destinations and service payloads are compared without prior helper state; this does not prove an executable state change.</p>
      <div class="scroll"><table><thead><tr><th>Result</th><th>Parameter</th><th>Target</th><th>Reference Value / Service</th><th>Candidate Value / Service</th></tr></thead><tbody>
      ${rows.map(row=>`<tr><td>${escapeHTML(row.kind)}</td><td>${escapeHTML((row.after||row.before)?.parameter||'—')}</td><td>${escapeHTML((row.after||row.before)?.entity_id||'—')}</td><td><code>${renderValue(row.before)}</code></td><td><code>${renderValue(row.after)}</code></td></tr>`).join('')||'<tr><td colspan="5">Neither run proposed an action.</td></tr>'}
      </tbody></table></div>`;
  }
  outputBreakdown(diff){
    if(!diff?.available)return '<p class="hint">Structured output comparison unavailable: a reference or candidate response failed validation.</p>';
    const rows=[
      ...(diff.changed||[]).map(x=>({kind:'Different',name:x.field,before:x.reference,after:x.candidate})),
      ...(diff.added||[]).map(x=>({kind:'Candidate only',name:x.field,after:x.candidate})),
      ...(diff.removed||[]).map(x=>({kind:'Reference only',name:x.field,before:x.reference})),
      ...(diff.unchanged||[]).map(x=>({kind:'Identical',name:x.field,before:x.value,after:x.value})),
    ];
    const value=x=>x===undefined?'—':escapeHTML(JSON.stringify(x)??'—');
    return `<p class="hint">Structured outputs: ${escapeHTML(diff.changed?.length??0)} different, ${escapeHTML(diff.added?.length??0)} candidate-only, ${escapeHTML(diff.removed?.length??0)} reference-only, ${escapeHTML(diff.unchanged?.length??0)} identical. Text is compared exactly, not semantically. Status and reason are reported separately.</p>
      <div class="scroll"><table><thead><tr><th>Result</th><th>Output field</th><th>Reference</th><th>Candidate</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${escapeHTML(r.kind)}</td><td>${escapeHTML(r.name)}</td><td><code>${value(r.before)}</code></td><td><code>${value(r.after)}</code></td></tr>`).join('')||'<tr><td colspan="4">No additional structured output fields.</td></tr>'}</tbody></table></div>`;
  }
  resultTable(rows){
    const entries=(rows||[]).map((row,index)=>{
      const proposals=row.proposal_comparison;
      const outputs=row.output_comparison;
      const baselineCount=proposals?.reference_count??row.baseline?.proposal_count;
      const candidateCount=proposals?.candidate_count??row.candidate?.proposal_count;
      const actionCount=`${fmt(baselineCount)} → ${fmt(candidateCount)}`;
      const match=proposals?.agreement==null?'—':proposals.agreement?'Yes':'No';
      const decision=row.agrees==null?'—':row.agrees?'Yes':'No';
      const outputMatch=outputs?.agreement==null?'—':outputs.agreement?'Yes':'No';
      const result=row.skipped_reason?`<span class="error">${escapeHTML(row.skipped_reason)}</span>`:
        row.candidate?.valid?'<span class="success">Proposal valid</span>':`<span class="error">${escapeHTML(row.candidate?.error||'Skipped')}</span>`;
      const detail={run_id:row.run_id,reference:{model:row.baseline_model,response:row.baseline_response,assessment:row.baseline},
        candidate:{model:row.model,response:row.response,assessment:row.candidate},
        proposed_action_difference:row.proposal_comparison,structured_output_difference:row.output_comparison,request_diagnostics:row.failure||row.baseline_failure||null,
        retry_history:row.retry_history||[],attempts:row.attempts,latency_ms:row.latency_ms};
      return `<tr><td><code>${escapeHTML((row.run_id||'').slice(0,12))}</code></td><td>${escapeHTML(stamp(row.timestamp))}</td>
        <td>${escapeHTML(row.baseline?.status||row.reference_status||'—')}</td><td>${escapeHTML(row.candidate?.status||'—')}</td>
        <td>${decision}</td><td>${outputMatch}</td><td>${escapeHTML(actionCount)}</td><td>${match}</td>
        <td>${row.latency_ms!=null?fmt(row.latency_ms)+' ms':'—'}</td><td>${result}</td>
        <td><button type="button" data-case-inspect="${index}" aria-haspopup="dialog" aria-label="Inspect diagnostics for run ${escapeHTML((row.run_id||'').slice(0,12))}">Inspect</button></td></tr>`;
    }).join('');
    return `<div class="scroll"><table><thead><tr><th>Historical Run</th><th>Time</th><th>Reference</th><th>Candidate</th><th>Decision Agreement</th><th>Output Agreement</th><th>Proposals (Ref → New)</th><th>Action Agreement</th><th>Latency</th><th>Result</th><th>Diagnostics</th></tr></thead>
      <tbody>${entries||'<tr><td colspan="11">No replay cases</td></tr>'}</tbody></table></div>`;
  }
  caseDialog(row){
    if(!row)return '';
    const proposals=row.proposal_comparison,outputs=row.output_comparison;
    const detail={run_id:row.run_id,reference:{model:row.baseline_model,response:row.baseline_response,assessment:row.baseline},
      candidate:{model:row.model,response:row.response,assessment:row.candidate},
      proposed_action_difference:proposals,structured_output_difference:outputs,request_diagnostics:row.failure||row.baseline_failure||null,
      retry_history:row.retry_history||[],attempts:row.attempts,latency_ms:row.latency_ms};
    const stateImpact=row.candidate?.state_impact==='not_captured'?'Historical output-helper states were not captured. Proposals remain comparable; effective state changes cannot be verified.':
      row.candidate?.state_impact==='not_verifiable'?'Historical target-state execution feasibility could not be verified.':
      row.candidate?.state_impact==='validated'?'Historical target-state validation was available.':'Historical target-state checks are separate from proposed actions.';
    return `<dialog id="case-diagnostics-dialog" class="case-dialog" aria-labelledby="case-diagnostics-title">
      <header class="case-dialog-head"><div><h3 id="case-diagnostics-title">Backtest Case Diagnostics</h3>
      <p class="hint">Run <code>${escapeHTML(row.run_id||'—')}</code> · ${escapeHTML(stamp(row.timestamp))}</p></div>
      <button id="close-case-diagnostics" type="button" aria-label="Close case diagnostics">Close ✕</button></header>
      <div class="case-dialog-body"><div class="hintbox">Archived input only · No Home Assistant actions executed.<p class="hint">${escapeHTML(stateImpact)}</p></div>
        <section class="case-dialog-section"><h4>Structured AI Output Differences</h4>${this.outputBreakdown(outputs)}</section>
        <section class="case-dialog-section"><h4>Proposed Action Comparison</h4>${this.proposalBreakdown(proposals)}</section>
        <section class="case-dialog-section"><details><summary>Full Case &amp; Provider Diagnostics</summary><pre>${safeJSON(detail)}</pre></details></section>
      </div></dialog>`;
  }
  metrics(items){const m=items||{};return `<div class="stats">${[['Evaluated',m.evaluated],['Skipped',m.skipped],['Valid',m.valid],['Invalid',m.invalid],['AI Adjust',m.adjust],['Decision Agreement',m.decision_agreement==null?'—':m.decision_agreement+'%'],['Output Agreement',m.output_agreement==null?'—':m.output_agreement+'%'],['Output Cases Compared',m.output_comparable??0],['Action Agreement',m.proposal_agreement==null?'—':m.proposal_agreement+'%'],['Action Cases Compared',m.proposal_comparable??0],['Provider Failures',m.provider_failures??0],['Historical Input Failures',m.historical_validation_failures??0],['Other Failures',m.other_failures??0],['Average Latency',m.latency_avg_ms==null?'—':m.latency_avg_ms+' ms'],['Reported Cost',m.reported_cost_usd==null?'Unknown':'$'+m.reported_cost_usd]].map(([label,value])=>`<div class="stat"><small>${label}</small><strong>${escapeHTML(fmt(value))}</strong></div>`).join('')}</div>`;}
  render(){if(!this.shadowRoot)return;const score=this._data.scorecard||{};const available=this.selectedCases();const count=this._source==='archive'?available.length:this._limit;const shadow=this._data.shadow||{};const rows=(this._data.evaluations||[]).filter(item=>this._tab==='comparison'?item.kind==='comparison':this._tab==='backtest'?item.kind==='backtest':this._tab==='shadow'?item.kind==='shadow':true);const output=this._detail;
    this.shadowRoot.innerHTML=`<style>
      :host{display:block;color:var(--primary-text-color);font:inherit}
      *{box-sizing:border-box} .card{padding:20px;background:var(--ha-card-background,var(--card-background-color));border:1px solid var(--divider-color);border-radius:var(--ha-card-border-radius,12px);display:grid;gap:15px;min-width:0}
      h3{margin:0;font-size:18px} h4{margin:0;font-size:15px} p{margin:0;line-height:1.6} .hint{font-size:13px;color:var(--secondary-text-color);line-height:1.5} .small{font-size:12px}
      .row{display:flex;flex-wrap:wrap;align-items:center;gap:12px}.between{justify-content:space-between} .controls{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px} .source{display:grid;gap:12px;flex:1;min-width:200px}
      label{display:flex;flex-direction:column;gap:6px;color:var(--secondary-text-color);font-size:13px;min-width:0} label span{font-weight:600}
      select,input{font:inherit;font-size:14px;border:1px solid var(--divider-color);border-radius:8px;background:var(--card-background-color);color:var(--primary-text-color);padding:10px 12px;min-height:42px;width:100%}
      button{font:inherit;font-size:14px;min-height:39px;border:1px solid var(--divider-color);border-radius:8px;background:var(--card-background-color);color:var(--primary-text-color);padding:8px 14px;cursor:pointer}
      button:hover:not(:disabled){background:var(--secondary-background-color,var(--card-background-color))} button:focus-visible,select:focus-visible{outline:2px solid var(--primary-color);outline-offset:2px}button:disabled{opacity:.5;cursor:wait}
      button.primary,.tabs button.active{background:var(--primary-color);border-color:var(--primary-color);color:var(--text-primary-color,#fff);font-weight:650}
      .tabs{display:flex;gap:5px;overflow-x:auto;flex-wrap:wrap;border-bottom:1px solid var(--divider-color);padding-bottom:9px} .tabs button{min-height:42px}
      .hintbox{background:var(--secondary-background-color,var(--card-background-color));border-left:3px solid var(--primary-color);border-radius:8px;padding:13px 15px;line-height:1.55;font-size:13px}
      .warn{border-left-color:var(--warning-color,#c78319)} .success{color:var(--success-color,#2e7d32)}.error{color:var(--error-color,#b71c1c);overflow-wrap:anywhere}
      .stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(118px,1fr));gap:9px}.stat{padding:12px;border:1px solid var(--divider-color);border-radius:9px;display:grid;gap:5px}.stat small{color:var(--secondary-text-color)}.stat strong{font-size:20px;overflow-wrap:anywhere}
      .scroll{overflow-x:auto;max-width:100%}table{width:100%;border-collapse:collapse;font-size:13px}th,td{padding:10px;text-align:left;border-bottom:1px solid var(--divider-color);vertical-align:top}th{white-space:nowrap;background:var(--secondary-background-color,var(--card-background-color))}td{overflow-wrap:anywhere}code,pre{font:12px ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
      pre{padding:13px;background:var(--secondary-background-color,var(--card-background-color));border:1px solid var(--divider-color);max-height:450px;overflow:auto;border-radius:8px}
      .feedback{border-top:1px solid var(--divider-color);padding-top:12px}.section{display:grid;gap:12px} .split{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}@media(max-width:680px){.split{grid-template-columns:1fr}}
    .case-dialog{color:var(--primary-text-color);background:var(--ha-card-background,var(--card-background-color,#252525));border:1px solid var(--divider-color);border-radius:14px;width:min(1150px,calc(100vw - 28px));max-width:none;max-height:min(92vh,960px);padding:0;box-shadow:0 18px 65px #0009;overflow:hidden}
    .case-dialog::backdrop{background:rgba(0,0,0,.66)}
    .case-dialog-head{display:flex;justify-content:space-between;align-items:center;gap:18px;padding:18px 22px;border-bottom:1px solid var(--divider-color)}
    .case-dialog-head>div{min-width:0}.case-dialog-head .hint{overflow-wrap:anywhere}
    .case-dialog-body{overflow-y:auto;overscroll-behavior:contain;max-height:calc(min(92vh,960px) - 90px);padding:20px 22px;display:grid;gap:22px}
    .case-dialog-section{display:grid;gap:10px;min-width:0}.case-dialog-section h4{font-size:16px}.case-dialog table{font-size:13px}.case-dialog td code{white-space:pre-wrap;overflow-wrap:anywhere}
    .case-dialog summary{cursor:pointer;padding:8px 0;font-weight:600}.case-dialog pre{max-height:55vh;white-space:pre-wrap}
    @media(max-width:600px){.case-dialog-head,.case-dialog-body{padding:14px}.case-dialog-head h3{font-size:16px}.case-dialog-head button{flex:0 0 auto}}
    [hidden]{display:none!important}.ep-native-control,.ep-native-entity-selector{width:100%;display:block;min-width:0}.ep-native-button{min-width:0}
    .controls input:not([type=checkbox]),.controls select,
    .section input:not([type=checkbox]),.section select {min-height:40px;max-height:40px;height:40px;}

    </style><div class="card"><div class="row between"><div><h3>Agent Evaluation</h3><p class="hint">Backtest recorded situations, compare configurations, verify reported outcomes and evaluate candidates in Shadow Mode.</p></div><button id="reload" ${this._busy?'disabled':''}>Refresh</button></div>
    ${this._dependencyReport?.missing?.length?`<div class="hintbox warn" role="status">Backtesting Input Warning: ${escapeHTML(this._dependencyReport.missing.join(', '))} referenced in the prompt but not configured for capture. Add these entities through Configuration Studio → Entities before recording new cases.</div>`:''}
    ${this._dependencyReport?.dynamic_references?.length?`<div class="hintbox warn">Dynamic Jinja references require manual historical-data review: ${escapeHTML(this._dependencyReport.dynamic_references.join(', '))}</div>`:''}
    <div class="controls"><label><span>Agent</span><select id="agent">${this._agents.map(a=>`<option value="${escapeHTML(a.agent_id)}" ${a.agent_id===this._agent?'selected':''}>${escapeHTML(a.name)}</option>`).join('')}</select></label></div>
    <div class="tabs" role="tablist">${[['backtest','Backtesting'],['comparison','Comparison'],['outcomes','Outcomes'],['shadow','Shadow Mode']].map(([id,title])=>`<button role="tab" aria-selected="${this._tab===id}" data-tab="${id}" class="${this._tab===id?'active':''}">${title}</button>`).join('')}</div>
    ${this._loading?'<p class="hint">Loading agents…</p>':''}
    ${this._tab==='backtest'||this._tab==='comparison'?`<div class="section"><h4>${this._tab==='backtest'?'Historical Backtesting':'Configuration Comparison'}</h4><div class="hintbox"><strong>Historical input integrity:</strong> Evaluations replay archived, previously sent Home Assistant context at its recorded timestamp. They never use live sensor states and never submit actions. A replay may send the archived context to OpenRouter and incur model charges. Missing or incompatible snapshots are explicitly skipped; inspect each failure for its reason. For changed entity or history-window requirements, choose Recorder Checkpoints or compare against a configuration with matching inputs.</div>
      <div class="controls"><label><span>Input Source</span><select id="input-source"><option value="archive" ${this._source==='archive'?'selected':''}>Archived Executions</option><option value="recorder" ${this._source==='recorder'?'selected':''}>Recorder Checkpoints</option></select></label><label><span>Historical Period</span><select id="period">${[['1','Last 24 Hours'],['7','Last 7 Days'],['30','Last 30 Days'],...(this._source==='archive'?[['90','Last 90 Days']]:[])].map(([v,t])=>`<option value="${v}" ${this._period===v?'selected':''}>${t}</option>`).join('')}</select></label>${this._source==='recorder'?`<label><span>Checkpoint Interval</span><select id="interval">${[15,30,60].map(n=>`<option value="${n}" ${this._interval===n?'selected':''}>${n} Minutes</option>`).join('')}</select></label>`:''}<label><span>Maximum Replay Cases</span><select id="limit">${[1,3,6,9,12].map(n=>`<option value="${n}" ${this._limit===n?'selected':''}>${n}</option>`).join('')}</select></label></div>
      <p class="hint">${this._source==='archive'?`${available.length} archived input${available.length===1?'':'s'} available. Only actual recorded executions are replayed.`:`Up to ${this._limit} past checkpoints reconstructed from Home Assistant Recorder; missing history is skipped without substituting live data.`}</p>
      <div class="split">${this.sourcePicker('candidate',this._candidate,this._candidateId)}${this._tab==='comparison'?this.sourcePicker('baseline',this._baseline,this._baselineId,true):'<div class="hintbox">The comparison reference is the original AI response archived with each historical execution.</div>'}</div>
      <div><button class="primary" id="run-evaluation" ${!count||this._busy?'disabled':''}>${this._busy?'Evaluating…':this._tab==='backtest'?'Run Backtest':'Compare Configurations'}</button></div></div>`:''}
    ${this._tab==='outcomes'?`<div class="section"><h4>Execution Outcomes</h4><p class="hint">After a normal action is submitted, EntityPilot reads the reported target state after 10 seconds. This checks state agreement, not physical consequences or causality.</p><div class="stats">${[['Archived Runs',score.runs||0],['Successful Runs',score.successful_runs||0],['Failed Runs',score.failed_runs||0],['State Verified',score.outcomes_verified||0],['State Mismatch',score.outcomes_mismatched||0],['Not Verifiable',score.outcomes_unverifiable||0]].map(([label,n])=>`<div class="stat"><small>${label}</small><strong>${fmt(n)}</strong></div>`).join('')}</div><div class="section"><h4>Optional Success Goal</h4><p class="hint">Compare one observed numeric Home Assistant entity against a goal after an execution. This does not change any action. A result indicates observed state agreement, not proof of causality.</p><div class="controls">
       <label><span>Observation Entity</span><input id="goal-entity" placeholder="sensor.example_room_temperature" value="${escapeHTML(this._data.goal?.entity_id||'')}"></label>
       <label><span>Comparison</span><select id="goal-comparison">${[['at_least','At Least'],['at_most','At Most'],['within','Within Tolerance']].map(([v,t])=>`<option value="${v}" ${this._data.goal?.comparison===v?'selected':''}>${t}</option>`).join('')}</select></label>
       <label><span>Target Value</span><input id="goal-target" type="number" step="any" value="${escapeHTML(this._data.goal?.target??'')}"></label>
       <label><span>Tolerance</span><input id="goal-tolerance" type="number" step="any" min="0" value="${escapeHTML(this._data.goal?.tolerance??0)}"></label>
       <label><span>Observation Delay (Minutes)</span><input id="goal-delay" type="number" min="1" max="1440" value="${escapeHTML(this._data.goal?.delay_minutes??30)}"></label>
       </div><div class="row"><button id="goal-save" class="primary" ${this._busy?'disabled':''}>Save Outcome Goal</button>${this._data.goal?`<button id="goal-remove" ${this._busy?'disabled':''}>Remove Goal</button>`:''}</div><p class="hint">Goal edits apply to future submissions. Pending checks for an older goal are canceled when it is replaced. Default ten-second state verification remains active.</p></div><div class="scroll"><table><thead><tr><th>Verified At</th><th>Action</th><th>Target</th><th>Outcome</th><th>Reported State</th></tr></thead><tbody>${(this._data.outcomes||[]).map(item=>`<tr><td>${escapeHTML(stamp(item.checked_at))}</td><td>${escapeHTML(item.parameter)}</td><td>${escapeHTML(item.entity_id)}</td><td>${escapeHTML(item.result)}</td><td>${escapeHTML(item.reported_state||item.detail||'—')}</td></tr>`).join('')||'<tr><td colspan="5">No verified action outcomes yet. Existing earlier executions are not retroactively verified.</td></tr>'}</tbody></table></div></div>`:''}
    ${this._tab==='shadow'?`<div class="section"><h4>Continuous Shadow Mode</h4><div class="hintbox warn">Shadow Mode is an evaluation workflow, not an operating mode. It never executes Home Assistant actions. Enabling it authorizes additional OpenRouter calls after normal successful runs (at most one every 15 minutes and 24 per UTC day).</div>
      <div class="controls"><label><span>Candidate Configuration</span><select id="shadow-source"><option value="active" ${this._shadowSource==='active'?'selected':''}>Active Configuration</option><option value="revision" ${this._shadowSource==='revision'?'selected':''}>Historical Revision</option></select></label>${this._shadowSource==='revision'?`<label><span>Revision</span><select id="shadow-id"><option value="">Select Revision</option>${this.choices('revision').map(item=>`<option value="${escapeHTML(item.id)}" ${item.id===this._shadowId?'selected':''}>${escapeHTML(item.label)}</option>`).join('')}</select></label>`:''}</div>
      <div class="row"><button class="${shadow.enabled?'':'primary'}" id="shadow-toggle" ${this._busy?'disabled':''}>${shadow.enabled?'Disable Shadow Mode':'Enable Shadow Mode'}</button><span class="hint">${shadow.enabled?'Enabled':'Disabled'} · Today: ${shadow.daily_count||0}/24 evaluations</span></div><p class="hint">Candidates use the same archived context from each production run. No candidate approval or action execution is possible. Historical instructions that need unavailable state are rejected.</p></div>`:''}
    ${this._status||this._error?`<div class="feedback" role="status">${this._status?`<p class="success">${escapeHTML(this._status)}</p>`:''}${this._error?`<p class="error">${escapeHTML(this._error)}</p>`:''}</div>`:''}
    ${output?`<div class="section"><h4>Evaluation Result</h4>${this.metrics(output.metrics)}<p class="hint">Decision agreement checks adjust/no_change. Output agreement compares structured AI values exactly (including alert flags and analysis texts). Action agreement compares policy-validated proposed destinations and service payloads, without requiring previous output-helper states. Actual state changes and write feasibility need historical target states. A dash means the relevant comparison is unavailable.</p>${this.resultTable(output.cases)}<details><summary>Evaluation Metadata &amp; Full Details</summary><pre>${safeJSON(output)}</pre></details></div>`:''}
    ${this._tab!=='outcomes'?`<div class="section"><h4>Saved Evaluations</h4><div class="scroll"><table><thead><tr><th>Created</th><th>Type</th><th>Cases</th><th>Decision Agreement</th><th>Output Agreement</th><th>Action Agreement</th><th>Detail</th></tr></thead><tbody>${rows.map(item=>`<tr><td>${escapeHTML(stamp(item.created_at))}</td><td>${escapeHTML(item.kind)}</td><td>${fmt(item.cases)}</td><td>${item.metrics?.decision_agreement==null?'—':escapeHTML(item.metrics.decision_agreement+'%')}</td><td>${item.metrics?.output_agreement==null?'—':escapeHTML(item.metrics.output_agreement+'%')}</td><td>${item.metrics?.proposal_agreement==null?'—':escapeHTML(item.metrics.proposal_agreement+'%')}</td><td><button data-detail="${escapeHTML(item.id)}" ${this._busy?'disabled':''}>View</button></td></tr>`).join('')||'<tr><td colspan="7">No saved evaluations in this section.</td></tr>'}</tbody></table></div></div>`:''}
    <p class="hint small">Evaluation results and state observations are retained for up to 90 days in agent-scoped storage. This area is restricted to Home Assistant administrators. Accuracy and causal impact cannot be inferred solely from matching historical decisions.</p></div>${this._caseIndex!==null?this.caseDialog(output?.cases?.[this._caseIndex]):''}`;
    this.bind();
    enhanceFormControls(this.shadowRoot,this._hass);
    enhanceButtons(this.shadowRoot,{selector:'.card .section button:not([role=tab]), .card .row button:not([role=tab]), .card #reload'});
    if(nativeAvailable('ha-selector')&&this._hass){
      const input=this.shadowRoot.getElementById('goal-entity');
      if(input){
        const selector=document.createElement('ha-selector');
        selector.hass=this._hass;selector.selector={entity:{}};selector.value=input.value;
        selector.classList.add('ep-native-entity-selector');
        selector.setAttribute('aria-label','Observation Entity');
        selector.addEventListener('value-changed',ev=>{
          const value=ev.detail?.value;
          if(typeof value==='string'){input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));}
        });
        input.before(selector);input.hidden=true;
      }
    }
  }
  bind(){const root=this.shadowRoot;const el=id=>root.getElementById(id);el('reload')?.addEventListener('click',async()=>{this._loading=true;this.render();try{this._loaded=false;this._loading=false;await this.loadIfNeeded();}catch(error){this._error=String(error?.message||error);}finally{this._loading=false;this.render();}});
    el('agent')?.addEventListener('change',async e=>{this._agent=e.target.value;this._loading=true;this.render();try{await this.loadAgent();}catch(error){this._error=String(error?.message||error);}finally{this._loading=false;this.render();}});
    root.querySelectorAll('[data-tab]').forEach(button=>button.addEventListener('click',()=>{this._tab=button.dataset.tab;this._caseIndex=null;if(this._tab==='comparison'&&this._source==='recorder'&&this._baseline==='archived')this._baseline='active';this._detail=null;this._error='';this.render();}));
    el('input-source')?.addEventListener('change',e=>{this._source=e.target.value;if(this._source==='recorder'&&Number(this._period)>30)this._period='30';if(this._source==='recorder'&&this._tab==='comparison'&&this._baseline==='archived')this._baseline='active';this.render();});
    el('interval')?.addEventListener('change',e=>{this._interval=Number(e.target.value);this.render();});
    el('period')?.addEventListener('change',e=>{this._period=e.target.value;this._detail=null;this.render();});el('limit')?.addEventListener('change',e=>{this._limit=Number(e.target.value);this._detail=null;this.render();});
    root.querySelectorAll('[data-source]').forEach(select=>select.addEventListener('change',e=>{if(select.dataset.source==='candidate'){this._candidate=e.target.value;this._candidateId='';}else{this._baseline=e.target.value;this._baselineId='';}this.render();}));
    root.querySelectorAll('[data-source-ref]').forEach(select=>select.addEventListener('change',e=>{if(select.dataset.sourceRef==='candidate')this._candidateId=e.target.value;else this._baselineId=e.target.value;}));
    el('shadow-source')?.addEventListener('change',e=>{this._shadowSource=e.target.value;this._shadowId='';this.render();});el('shadow-id')?.addEventListener('change',e=>this._shadowId=e.target.value);
    el('run-evaluation')?.addEventListener('click',()=>this.runEvaluation());el('shadow-toggle')?.addEventListener('click',()=>this.toggleShadow());el('goal-save')?.addEventListener('click',()=>this.saveGoal());el('goal-remove')?.addEventListener('click',()=>this.removeGoal());
    root.querySelectorAll('[data-case-inspect]').forEach(button=>button.addEventListener('click',()=>{
      this._caseIndex=Number(button.dataset.caseInspect);this.render();
    }));
    const dialog=el('case-diagnostics-dialog');
    if(dialog){
      dialog.addEventListener('close',()=>{this._caseIndex=null;});
      el('close-case-diagnostics')?.addEventListener('click',()=>dialog.close());
      dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close();});
      if(typeof dialog.showModal==='function'&&!dialog.open)dialog.showModal();
    }
    root.querySelectorAll('[data-detail]').forEach(button=>button.addEventListener('click',async()=>{this._busy=true;this.render();try{this._detail=await this.ws('evaluation/detail',{agent_id:this._agent,evaluation_id:button.dataset.detail});this._caseIndex=null;this._error='';}catch(error){this._error=String(error?.message||error);}finally{this._busy=false;this.render();}}));
  }
  async runEvaluation(){if(this._busy)return;const runs=this._source==='archive'?this.selectedCases():[];if(this._source==='archive'&&!runs.length){this._error='No archived historical runs in this period';this.render();return;}
    if(this._source==='recorder'&&this._tab==='comparison'&&this._baseline==='archived'){this._error='Choose a Baseline Configuration for Recorder checkpoints';this.render();return;}
    if((this._candidate!=='active'&&!this._candidateId)||(this._tab==='comparison'&&this._baseline!=='archived'&&this._baseline!=='active'&&!this._baselineId)){this._error='Select the required configuration revision or draft';this.render();return;}
    const request={agent_id:this._agent,kind:this._tab==='comparison'?'comparison':'backtest',run_ids:runs,limit:this._source==='archive'?runs.length:this._limit,input_source:this._source,period_days:Number(this._period),interval_minutes:this._interval,candidate_source:this._candidate,baseline_source:this._tab==='comparison'?this._baseline:'archived'};
    if(this._candidateId&&this._candidate!=='active')request.candidate_id=this._candidateId;
    if(this._tab==='comparison'&&this._baselineId&&!['active','archived'].includes(this._baseline))request.baseline_id=this._baselineId;
    this._busy=true;this._error='';this.render();try{const result=await this.ws('evaluation/run',request);this._status='Evaluation started in background. Progress and result link appear in Task Status.';this._job=result.job;window.dispatchEvent(new Event('entitypilot-job-started'));}catch(error){this._error=String(error?.message||error);this._status='';}finally{this._busy=false;this.render();}
  }
  async saveGoal(){
    if(this._busy)return;const root=this.shadowRoot;
    const entity_id=root.getElementById('goal-entity')?.value?.trim(),comparison=root.getElementById('goal-comparison')?.value;
    const target=Number(root.getElementById('goal-target')?.value),tolerance=Number(root.getElementById('goal-tolerance')?.value),delay_minutes=Number(root.getElementById('goal-delay')?.value);
    if(!entity_id||!root.getElementById('goal-target')?.value){this._error='Enter an observation entity and target value';this.render();return;}
    this._busy=true;this.render();try{const result=await this.ws('evaluation/goal',{agent_id:this._agent,goal:{entity_id,comparison,target,tolerance,delay_minutes}});this._data.goal=result.goal;this._status='Outcome goal saved for future action submissions.';this._error='';}catch(error){this._error=String(error?.message||error);}finally{this._busy=false;this.render();}
  }
  async removeGoal(){
    if(this._busy)return;
    if(!await confirmWithHass(this,{title:'Remove Outcome Goal',message:'Remove the custom outcome criterion and cancel its pending observations? Default action-state verification remains enabled.',confirmLabel:'Remove Goal'}))return;
    this._busy=true;this.render();try{await this.ws('evaluation/goal',{agent_id:this._agent,goal:null});this._data.goal=null;this._status='Custom outcome goal removed.';this._error='';}catch(error){this._error=String(error?.message||error);}finally{this._busy=false;this.render();}
  }
  async toggleShadow(){if(this._busy)return;const enabled=!this._data.shadow?.enabled;if(enabled&&this._shadowSource==='revision'&&!this._shadowId){this._error='Select a revision';this.render();return;}
    if(enabled&&!await confirmWithHass(this,{title:'Enable Shadow Evaluation',message:'Evaluate a candidate after future successful production runs? This creates extra OpenRouter requests (maximum 24 per UTC day, at least 15 minutes apart) and never executes actions.',confirmLabel:'Enable Shadow Mode'}))return;
    this._busy=true;this.render();try{const request={agent_id:this._agent,enabled,candidate_source:this._shadowSource};if(this._shadowSource==='revision'&&this._shadowId)request.candidate_id=this._shadowId;this._data.shadow=await this.ws('evaluation/shadow',request);this._status=enabled?'Shadow Mode enabled.':'Shadow Mode disabled.';this._error='';}catch(error){this._error=String(error?.message||error);}finally{this._busy=false;this.render();}
  }
}
if (!customElements.get('entitypilot-agent-evaluation')) customElements.define('entitypilot-agent-evaluation',EntityPilotEvaluation);
