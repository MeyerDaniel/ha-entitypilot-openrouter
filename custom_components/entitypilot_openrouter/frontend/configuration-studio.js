import {helpLinkHTML,HELP_CSS} from './help-links.js?v=3.3.15';
import {confirmWithHass} from './ha-confirm-v2.js';
import {enhanceCodeEditors,enhanceFormControls,mountMultipleEntitySelector,mountTargetSelectors,enhanceButtons,scheduleNativeEnhancement} from './native-ui-adapter.js?v=3.3.15';
/* EntityPilot Configuration Studio v3.3.15.
 * Embedded in the native HA panel; all validation and writes remain server-side.
 * No dependency on private HA frontend components or additional Lovelace resources.
 */
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const pretty = value => JSON.stringify(value === undefined ? null : value, null, 2);
const clone = value => JSON.parse(JSON.stringify(value));
const utcDate = value => value ? new Date(value).toLocaleString() : '—';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const names = {name:'Agent Name',description:'Description',model:'Model',prompt:'Prompt',state_entities:'Current-State Entities',history_entities:'Recorder History Entities',history_window:'History Window',response_schema:'Response Schema',action_policy:'Actions and Approval',sampling:'Provider sampling',generation_values:'Saved generation values',reasoning:'Reasoning',pricing:'Pricing filter',run_history_retention_days:'Archive retention'};
const TABS = [['basics','General'],['prompt','Prompt'],['entities','Entities'],['schema','Response Schema'],['policy','Approval & Actions'],['generation','OpenRouter Configuration'],['settings','Advanced Settings'],['advanced','Complete JSON']];
const SAMPLE = {temperature:0.2,top_p:1,top_k:40,reasoning:'medium'};
/** Strict OpenRouter schemas must list every property as required. */
export function ensureResponseFields(configuration) {
  const c=clone(configuration);
  const schema=c.response_schema&&typeof c.response_schema==='object'&&!Array.isArray(c.response_schema)?c.response_schema:{};
  schema.type='object';schema.properties??={};
  schema.properties.status??={type:'string',enum:['adjust','no_change']};
  schema.properties.reason??={type:'string',minLength:1,maxLength:255};
  if(!schema.properties.status.description||schema.properties.status.description==="Agent decision. 'adjust' requests validated actions; other permitted status values report no requested adjustment, depending on the agent policy.")schema.properties.status.description="AI decision: 'adjust' proposes a change; other statuses request no change.";
  if(!schema.properties.reason.description||schema.properties.reason.description==='Brief factual explanation of the decision, displayed in the run history and approval review.')schema.properties.reason.description='Brief explanation of the AI decision, shown in results and approval reviews.';
  schema.additionalProperties=false;
  schema.required=Object.keys(schema.properties);
  c.response_schema=schema;
  return c;
}
/** Cosmetic updates to built-in descriptions do not make an untouched agent dirty.
 * Once the user edits a field and saves, the new descriptions are persisted. */
export function onlyDefaultDescriptionsUpdated(original, normalized){
  const compared=clone(normalized);
  for(const key of ['status','reason']){
    const originalDescription=original?.response_schema?.properties?.[key]?.description;
    if(typeof originalDescription==='string'&&compared?.response_schema?.properties?.[key]){
      compared.response_schema.properties[key].description=originalDescription;
    }
  }
  return same(compared,original);
}
export function policyEffect(mode,approval){
  if(mode==='ask')return 'Ask analyzes Home Assistant data and shows recommendations only. No approval or action execution is possible.';
  if(mode==='agent'&&approval==='human')return 'Agent evaluates proposals only when the AI returns status=adjust. Valid changes wait for Human Approval; no action executes before approval.';
  if(mode==='agent'&&approval==='none')return 'Agent evaluates proposals only when status=adjust and automatically submits permitted, locally validated actions without human approval.';
  return 'Select a Mode and Approval Process to see what will happen.';
}
export function requiredModelParameters(config){
  const sampling=config?.sampling||{};
  const keys=['structured_outputs'];
  for(const name of ['temperature','top_p','top_k'])if(sampling[name]!==null&&sampling[name]!==undefined)keys.push(name);
  if(config?.reasoning&&config.reasoning!=='off')keys.push('reasoning');
  return keys;
}
export function deadlineParts(totalMinutes){
  const total=Number(totalMinutes);
  if(!Number.isInteger(total)||total<60||total>10080)throw new Error('Approval Deadline must be between 1 hour and 7 days');
  return {days:Math.floor(total/1440),hours:Math.floor(total%1440/60),minutes:total%60};
}
export function deadlineMinutes(days,hours,minutes){
  const values=[days,hours,minutes].map(Number);
  if(values.some(v=>!Number.isInteger(v)||v<0))throw new Error('Enter nonnegative whole days, hours and minutes');
  if(values[1]>23||values[2]>59)throw new Error('Hours must be 0–23 and minutes 0–59');
  const total=values[0]*1440+values[1]*60+values[2];
  if(total<60||total>10080)throw new Error('Approval Deadline must be between 1 hour and 7 days');
  return total;
}
export function deadlineLabel(totalMinutes){
  const {days,hours,minutes}=deadlineParts(totalMinutes);
  return [days?`${days} ${days===1?'day':'days'}`:'',hours?`${hours} ${hours===1?'hour':'hours'}`:'',minutes?`${minutes} ${minutes===1?'minute':'minutes'}`:''].filter(Boolean).join(', ');
}
export function fixedActionFromYAML(source){
  const action=source.match(/^action:\s*([a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*)\s*$/m)?.[1]||'';
  const entity=source.match(/^\s+entity_id:\s*([a-z_][a-z0-9_]*\.[a-z0-9_]+)\s*$/m)?.[1]||'';
  return {actions:action?[action]:[],entities:entity?[entity]:[]};
}

/** Non-executing advisory discovery. Backend AST parser is authoritative. */
export function detectPromptEntities(prompt){
  const found=new Set();
  // Do not parse an ordinary sentence like "Read 'light.gallery_spots'".
  const templateParts=String(prompt||'').match(/{{[\s\S]*?}}|{%[\s\S]*?%}/g)||[];
  for(const source of templateParts){
    const direct=/(?:ref|state_attr|is_state|is_state_attr|has_value|states|expand)\s*\(\s*(['"])([a-z_][a-z0-9_]*\.[a-z0-9_]+)\1/g;
    for(const m of source.matchAll(direct))found.add(m[2]);
    const item=/(?:states|entities)\s*\[\s*(['"])([a-z_][a-z0-9_]*\.[a-z0-9_]+)\1\s*\]/g;
    for(const m of source.matchAll(item))found.add(m[2]);
    const dotted=/states\.([a-z_][a-z0-9_]*)\.([a-z0-9_]+)/g;
    for(const m of source.matchAll(dotted))found.add(m[1]+'.'+m[2]);
  }
  return [...found].sort();
}

/* Pure, DOM-independent reducers for a unified Configuration Studio Entities table.
 * The canonical JSON remains state_entities[], history_entities[], history_window.
 * No entity is allowed to appear twice, and removing a row clears both sources.
 */
const normalize = value => String(value ?? '').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase();
export const words = query => normalize(query).split(/\s+/).filter(Boolean);

/** Search every word in either entity ID or friendly name, regardless of order. */
export function matchEntity(query, entity) {
  const searchable = normalize([entity.entity_id,entity.name??entity.friendly_name].join(' '));
  return words(query).every(token=>searchable.includes(token));
}

/** Build one stable row per entity; Recorder wins if old config contains duplicates. */
export function entityRows(configuration, registry={}) {
  const current = new Set(configuration.state_entities??[]);
  const history = new Set(configuration.history_entities??[]);
  return [...new Set([...current,...history])].map(entity_id=>({
    entity_id,
    name: registry[entity_id]?.attributes?.friendly_name || registry[entity_id]?.name || entity_id,
    range: history.has(entity_id)?'shared_history':'latest_state'
  })).sort((a,b)=>a.name.localeCompare(b.name));
}

/** Update in one atomic operation: switching a row never changes other entities. */
export function setEntityRange(configuration, entity_id, range) {
  if(!['latest_state','shared_history'].includes(range))throw new Error('Unknown entity range');
  if(typeof entity_id!=='string'||!/^[a-z_][a-z0-9_]*\.[a-z0-9_]+$/.test(entity_id))throw new Error('Invalid entity ID');
  const state_entities=[...new Set(configuration.state_entities||[])].filter(id=>id!==entity_id);
  const history_entities=[...new Set(configuration.history_entities||[])].filter(id=>id!==entity_id);
  if(range==='latest_state')state_entities.push(entity_id);else history_entities.push(entity_id);
  return {...configuration,state_entities,history_entities};
}
export function removeEntity(configuration, entity_id) {
  return {...configuration,
    state_entities:(configuration.state_entities||[]).filter(id=>id!==entity_id),
    history_entities:(configuration.history_entities||[]).filter(id=>id!==entity_id)};
}

/** Explicitly avoid a fourth JSON key for the table representation. */
export function preserveCanonicalShape(configuration) {
  const updated={...configuration};
  delete updated.entity_rows;
  delete updated.data_range;
  return updated;
}

// All selectors continue to output the backend's existing history_window string.
// The current backend understands -Nh (fractional hours), -Nd, today,
// yesterday, this_week, daily@HH:MM-HH:MM and absolute ISO ranges.
export const HISTORY_PRESETS = Object.freeze([
  {label:'Last 15 minutes',value:'-0.25h'},
  {label:'Last hour',value:'-1h'},
  {label:'Last 4 hours',value:'-4h'},
  {label:'Last 12 hours',value:'-12h'},
  {label:'Last 24 hours',value:'-24h'},
  {label:'Last 7 days',value:'-7d'},
  {label:'Last 30 days',value:'-30d'},
  {label:'Today',value:'today'},
  {label:'Yesterday',value:'yesterday'},
  {label:'This week',value:'this_week'},
]);

export function relativeWindow(amount,unit) {
  const n=Number(amount);
  if(!Number.isFinite(n)||n<=0||!Number.isInteger(n))throw new Error('Enter a positive whole duration');
  if(unit==='minutes'){
    if(n>365*24*60)throw new Error('History cannot exceed 365 days');
    // Existing backend supports decimal hours but not a `m` suffix.
    return `-${Number((n/60).toPrecision(13))}h`;
  }
  if(unit==='hours'&&n<=365*24)return `-${n}h`;
  if(unit==='days'&&n<=365)return `-${n}d`;
  throw new Error('Unknown unit or history exceeds 365 days');
}

export function windowSelectorHint(window) {
  if(HISTORY_PRESETS.some(p=>p.value===window))return HISTORY_PRESETS.find(p=>p.value===window)?.label;
  if(/^-(?:\d+(?:\.\d+)?)[hd]$/i.test(window))return `Rolling ${window.slice(1)}`;
  if(/^daily@\d\d:\d\d-\d\d:\d\d$/.test(window))return 'Latest completed daily interval';
  if(/^\d{4}-\d\d-\d\dT.+\/\d{4}-\d\d-\d\dT.+$/.test(window))return 'Explicit date range';
  return 'Custom interval — check against Home Assistant';
}

/** Model generation controls can be represented as sliders without changing JSON. */
export const GENERATION_SLIDERS = Object.freeze({
  temperature:{min:0,max:2,step:0.05},
  top_p:{min:0,max:1,step:0.01},
  top_k:{min:0,max:200,step:1},
});

const ENTITY_ID = /^[a-z_][a-z0-9_]*\.[a-z0-9_]+$/;

// Line-based LCS diff, capped to avoid quadratic work on very large prompts.
export function diffLines(before, after) {
  const a = String(before ?? '').split('\n'), b = String(after ?? '').split('\n');
  if (a.length * b.length > 160000) return [...a.map(text=>({kind:'remove',text})), ...b.map(text=>({kind:'add',text}))];
  const m = Array.from({length:a.length+1},()=>new Uint32Array(b.length+1));
  for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--)m[i][j]=a[i]===b[j]?m[i+1][j+1]+1:Math.max(m[i+1][j],m[i][j+1]);
  const out=[];let i=0,j=0;
  while(i<a.length||j<b.length){if(i<a.length&&j<b.length&&a[i]===b[j]){out.push({kind:'same',text:a[i++]});j++;}
    else if(j<b.length&&(i===a.length||m[i][j+1]>m[i+1][j]))out.push({kind:'add',text:b[j++]});
    else out.push({kind:'remove',text:a[i++]});}
  return out;
}
export function entityMatches(hass, term, excluded=[]) {
  const query=String(term||'').trim().toLowerCase();
  const result=[];
  const entries=new Set([...Object.keys(hass?.states||{}),...Object.keys(hass?.entities||{})]);
  for(const id of entries){if(excluded.includes(id))continue;
    const record=hass?.entities?.[id], state=hass?.states?.[id];
    const title=state?.attributes?.friendly_name||record?.name||record?.original_name||id;
    if(matchEntity(query,{entity_id:id,name:title}))result.push({id,title});}
  result.sort((a,b)=>{
    const ar=a.id.toLowerCase().startsWith(query)?0:1,br=b.id.toLowerCase().startsWith(query)?0:1;
    return ar-br||a.title.localeCompare(b.title)||a.id.localeCompare(b.id);});
  return result.slice(0,10);
}
// Only these domains have allowlisted write services in target_services.py.
const WRITE_DOMAINS = {number:['input_number','number'],text:['input_text','text'],boolean:['input_boolean']};
export function kindFromEntity(entityId) {
  const domain=String(entityId||'').split('.')[0];
  return Object.keys(WRITE_DOMAINS).find(kind=>WRITE_DOMAINS[kind].includes(domain))||null;
}
export function kindFromSchema(type) {
  return type==='string'?'text':type==='integer'||type==='number'?'number':type==='boolean'?'boolean':null;
}
export function responseFields(schema) {
  // Only scalar top-level fields can be mapped automatically. Complex nested,
  // union and $ref response contracts remain available in Complete JSON.
  return Object.entries(schema?.properties||{}).filter(([,v])=>v&&!v.$ref&&kindFromSchema(v.type))
    .map(([key,v])=>({key,kind:kindFromSchema(v.type),schemaType:v.type,description:v.description||''}))
    .filter(field=>/^[a-z][a-z0-9_]*$/.test(field.key));
}
export function writableEntityMatches(hass, query, kind, currentEntity='') {
  if(!kind||!WRITE_DOMAINS[kind])return [];
  const domains=WRITE_DOMAINS[kind];
  // Do not suggest read-only sensors, even if their states are numeric.
  const available=new Set([...Object.keys(hass?.states||{}),...Object.keys(hass?.entities||{})]);
  return [...available].filter(id=>domains.includes(id.split('.')[0]) && id!==currentEntity)
    .map(id=>({id,title:hass?.states?.[id]?.attributes?.friendly_name||hass?.entities?.[id]?.name||hass?.entities?.[id]?.original_name||id}))
    .filter(v=>!query||`${v.id} ${v.title}`.toLowerCase().includes(String(query).trim().toLowerCase()))
    .sort((a,b)=>a.title.localeCompare(b.title)||a.id.localeCompare(b.id)).slice(0,12);
}
function policyKind(info,entityId,storedType) {return info?.kind||kindFromEntity(entityId)||storedType||null;}
function policyFieldOptions(fields,current,labelFor) {
  const keys=new Set(fields.map(x=>x.key));
  const legacy=current&&!keys.has(current)?`<option value="${escapeHTML(current)}" selected>${escapeHTML(current)} · existing mapping</option>`:'';
  return `${legacy}${fields.map(x=>`<option value="${escapeHTML(x.key)}" ${x.key===current?'selected':''}>${escapeHTML(labelFor?labelFor(x):x.key)}</option>`).join('')}`;
}
function lines(value){return typeof value==='string'?value:pretty(value);}
function pathGet(value,path){return path.split('.').reduce((current,key)=>current?.[key],value);}
function pathSet(root,path,value){const keys=path.split('.');let node=root;for(const key of keys.slice(0,-1)){if(!node[key]||typeof node[key]!=='object'||Array.isArray(node[key]))node[key]={};node=node[key];}node[keys.at(-1)]=value;}
function input(label,path,value,{kind='text',min,max,step,help,optional=false,placeholder='',options=null}={}){
  const attr=`data-path="${escapeHTML(path)}" data-kind="${kind}" ${optional?'data-optional="true"':''}`;
  const description=help?`<small>${escapeHTML(help)}</small>`:'';
  const common=`${min!==undefined?`min="${min}"`:''} ${max!==undefined?`max="${max}"`:''} ${step!==undefined?`step="${step}"`:''}`;
  let control;
  if(kind==='checkbox')control=`<input type="checkbox" ${attr} ${value?'checked':''}>`;
  else if(options)control=`<select ${attr}>${options.map(([v,t])=>`<option value="${escapeHTML(v)}" ${String(value??'')===String(v)?'selected':''}>${escapeHTML(t)}</option>`).join('')}</select>`;
  else if(kind==='textarea')control=`<textarea ${attr} ${path==='prompt'?'data-native-code="jinja2" data-entitypilot-ref="true" data-editor-size="prompt" aria-label="Analysis Instruction"':''} class="prompt" placeholder="${escapeHTML(placeholder)}">${escapeHTML(value??'')}</textarea>`;
  else control=`<input type="${kind==='number'?'number':'text'}" ${attr} ${common} value="${escapeHTML(value??'')}" placeholder="${escapeHTML(placeholder)}">`;
  return `<label class="form-field ${kind==='checkbox'?'check':''}"><span>${escapeHTML(label)}</span>${control}${description}</label>`;
}
function num(label,path,value,min,max,step=1,help=''){return input(label,path,value,{kind:'number',min,max,step,help});}
function select(label,path,value,options,help=''){return input(label,path,value,{options,help});}
function text(label,path,value,help=''){return input(label,path,value,{help});}

export class EntityPilotConfigurationStudio extends HTMLElement {
  constructor(){super();this.attachShadow({mode:'open'});this._hass=null;this._data=null;this._draft=null;this._agents=[];this._agentId='';this._tab='basics';this._schemaMode='form';this._loaded=false;this._busy=false;this._dirty=false;this._message='';this._validationMessage='';this._error='';this._revisions=[];this._drafts=[];this._restoreId=null;this._savedDraftId=null;this._rawError='';this._diffMode='unified';this._entityFocus='';this._entityPick=-1;this._touched=false;this._lastEditorTab='basics';this._creating=false;this._pendingToken='';this._serverDependencies=null;this._modelRows=[];this._modelError='';this._modelLoading=false;this._modelSource='';this._modelSearch='';this._modelTier='all';this._priceDetailsOpen=false;this._priceRanges={prompt:{min:0,max:null},completion:{min:0,max:null}};this._modelSort='name';this._modelAscending=true;this._modelPage=0;this._templateSamples={};this._templatePreviews={};this._templatePreviewTokens={};this._serverDependencies=null;this._dependencySeq=0}
  set hass(value){this._hass=value;} // Do not rerender on frequent HA state updates: preserve focus/scroll.
  connectedCallback(){this._render();}
  disconnectedCallback(){this._toolbarObserver?.disconnect();}
  async _ws(command,fields={}){if(!this._hass?.callWS)throw new Error('Not connected to Home Assistant');return this._hass.callWS({type:`entitypilot_openrouter/studio/${command}`,...fields});}
  async loadIfNeeded(){if(!this._loaded){this._loaded=true;await this.refreshAgents();}}
  async refreshAgents(){try{this._error='';const data=await this._ws('agents');this._agents=data.agents||[];if(!this._agents.some(a=>a.agent_id===this._agentId))this._agentId=this._agents[0]?.agent_id||'';if(this._agentId)await this.loadAgent();else this._render();}catch(e){this._fail(e);}}
  async loadAgent(){if(!this._agentId)return;this._creating=false;this._busy=true;this._render();try{const data=await this._ws('get',{agent_id:this._agentId});this._data=data;this._draft=ensureResponseFields(data.configuration);this._revisions=data.revisions||[];this._savedDraftId=null;this._restoreId=null;this._dirty=!same(this._draft,data.configuration)&&!onlyDefaultDescriptionsUpdated(data.configuration,this._draft);this._message='';this._validationMessage='';this._error='';this._rawError='';this._touched=false;this._entityFocus='';this._pendingToken='';this._serverDependencies=null;this._modelRows=[];this._modelError='';this._modelSource='';const list=await this._ws('drafts',{agent_id:this._agentId});this._drafts=list.drafts||[];}catch(e){this._error=String(e?.message||e);}finally{this._busy=false;this._render();}}
  _fail(error){this._error=String(error?.message||error);if(this._touched)this._showError();else this._render();}
  _autoIncludePrompt(configuration){
    const found=detectPromptEntities(configuration?.prompt||'');
    const states=[...(configuration?.state_entities||[])];
    const history=new Set(configuration?.history_entities||[]);
    for(const id of found)if(!history.has(id)&&!states.includes(id))states.push(id);
    return {...configuration,state_entities:states};
  }
  _commit(value){value=this._autoIncludePrompt(value);if(!same(value,this._draft)){this._draft=value;this._dirty=true;this._restoreId=null;this._savedDraftId=null;}this._rawError='';this._touched=false;}
  _sync(){if(!this._draft||!this._touched)return;
    const tokenField=this.shadowRoot.getElementById('openrouter-token');
    if(tokenField){this._pendingToken=tokenField.value; if(this._pendingToken)this._dirty=true;}
    const draft=clone(this._draft),root=this.shadowRoot;
    if(this._tab==='advanced'||(this._tab==='schema'&&this._schemaMode==='json')){
      const field=root.querySelector('[data-json-editor]');if(!field)return;
      let value;try{value=JSON.parse(field.value);}catch(e){this._rawError=field.value;throw new Error(`Invalid JSON: ${e.message}`);}
      if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Expected a JSON object');
      if(this._tab==='advanced')this._commit(ensureResponseFields(value));else{draft.response_schema=value;this._commit(ensureResponseFields(draft));}return;
    }
    for(const node of root.querySelectorAll('[data-path]')){
      const kind=node.dataset.kind;let value;
      if(kind==='checkbox')value=node.checked;
      else if(kind==='number'){
        if(node.value===''){if(node.dataset.optional)value=null;else throw new Error(`${node.closest('label')?.querySelector('span')?.textContent||node.dataset.path} requires a number`);}
        else {value=Number(node.value);if(!Number.isFinite(value))throw new Error('Enter a valid number for '+node.dataset.path);}
      }else value=node.value;
      pathSet(draft,node.dataset.path,value);
    }
    if(this._tab==='generation'){
      const generation=clone(draft.generation_values||{}),sampling=clone(draft.sampling||{});
      for(const [key,limits] of Object.entries({temperature:[0,2],top_p:[0,1],top_k:[0,200]})){
        const enabled=root.querySelector(`[data-sample-enabled="${key}"]`);
        const value=root.querySelector(`[data-sample-value="${key}"]`);
        if(!enabled||!value)continue;
        const numValue=Number(value.value);
        if(!Number.isFinite(numValue)||numValue<limits[0]||numValue>limits[1]||(key==='top_k'&&!Number.isInteger(numValue)))throw new Error(`Invalid ${key} value`);
        generation[key]=numValue;sampling[key]=enabled.checked?numValue:null;
      }
      const effort=root.querySelector('[data-reasoning-effort]'),reasoningEnabled=root.querySelector('[data-reasoning-enabled]');
      if(effort&&reasoningEnabled){generation.reasoning=effort.value;draft.reasoning=reasoningEnabled.checked?effort.value:'off';}
      draft.sampling=sampling;draft.generation_values=generation;
    }
    if(this._tab==='policy'){
      const policy=draft.action_policy??={mode:'ask',actions:{}};
      if(policy.mode==='ask'){
        delete policy.approval;
        delete policy.expires_minutes;
      }else if(policy.mode==='agent'){
        policy.approval ||= 'human';
        if(policy.approval==='human'){
          const control=key=>root.querySelector(`[data-approval-${key}]`);
          policy.expires_minutes=control('days')&&control('hours')&&control('minutes')
            ? deadlineMinutes(control('days').value,control('hours').value,control('minutes').value)
            : policy.expires_minutes??1440;
        }else delete policy.expires_minutes;
      }
    }
    if(this._tab==='schema'&&this._schemaMode==='form'){
      const schema=clone(draft.response_schema||{});schema.type='object';schema.properties={};schema.required=[];const seen=new Set();
      for(const row of root.querySelectorAll('[data-schema-row]')){
        const old=row.dataset.schemaRow;const key=row.querySelector('[data-schema-key]').value.trim();
        if((old==='status'||old==='reason')&&key!==old)throw new Error('System response fields cannot be renamed');
        if(!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key))throw new Error('Schema property names must start with a letter or underscore and use letters, digits, underscores');
        if(seen.has(key))throw new Error('Duplicate schema property: '+key);seen.add(key);
        const original=this._draft.response_schema?.properties?.[old]||{type:'string'};
        const definition=clone(original);const chosen=row.querySelector('[data-schema-type]').value;
        if(chosen!==String(definition.type||'string')){
          if(['object','array'].includes(chosen))throw new Error('Use JSON mode to define nested object or array properties');
          for(const oldKey of ['properties','items','$ref','oneOf','anyOf','allOf','enum','minimum','maximum','minLength','maxLength','pattern'])delete definition[oldKey];
          definition.type=chosen;
        }
        const description=row.querySelector('[data-schema-description]').value.trim();if(description)definition.description=description;else delete definition.description;
        if(key==='reason')definition.minLength=row.querySelector('[data-schema-required]')?.checked?Math.max(1,Number(definition.minLength)||0):0;
        schema.properties[key]=definition;
        schema.required.push(key);
      }
      schema.additionalProperties=false; // strict provider response always sealed
      draft.response_schema=schema;
    }
    if(this._tab==='policy'){
      const policy=clone(draft.action_policy||{});
      const rows=root.querySelectorAll('[data-policy-row]');
      if(rows.length){const parameters={};
        for(const row of rows){
          const key=row.querySelector('[data-policy-key]')?.value.trim()||'';
          if(!/^[a-z][a-z0-9_]*$/.test(key))throw new Error('Action keys must be lowercase words with underscores');
          if(Object.hasOwn(parameters,key))throw new Error('Duplicate action key: '+key);
          const old=row.dataset.policyRow,original=this._draft.action_policy?.actions||{},value=clone(original[old]||{});
          if(row.querySelector('[data-template-yaml]')){
            parameters[key]={type:'template',template:row.querySelector('[data-template-yaml]').value,
              allow:fixedActionFromYAML(row.querySelector('[data-template-yaml]').value)};
            continue;
          }
          for(const node of row.querySelectorAll('[data-policy-attr]')){
            const attr=node.dataset.policyAttr,raw=node.value.trim();if(raw===''){delete value[attr];continue;}
            if(['min','max','max_delta'].includes(attr)){const v=Number(raw);if(!Number.isFinite(v))throw new Error(`${key}: invalid ${attr}`);value[attr]=v;}
            else if(['min_length','max_length'].includes(attr)){const v=Number(raw);if(!Number.isInteger(v))throw new Error(`${key}: invalid ${attr}`);value[attr]=v;}
            else if(attr==='allowed_values'){
              if(raw !== (Array.isArray(value[attr]) ? value[attr].join(', ') : ''))
                value[attr]=raw.split(',').map(x=>x.trim()).filter(Boolean);
            }else value[attr]=raw;
          }
          const selected=responseFields(draft.response_schema).find(x=>x.key===key);
          if(!selected)throw new Error(`${key}: choose an existing scalar response field`);
          const targetKind=kindFromEntity(value.entity_id);
          if(targetKind && selected.kind!==targetKind)
            throw new Error(`${key}: ${selected.schemaType} cannot be written to ${value.entity_id}. Select a compatible writable target.`);
          // Only named-field policies are supported; never persist pointer aliases.
          for(const removed of ['path','reason_path','response_field'])delete value[removed];
          const kind=kindFromEntity(value.entity_id);
          if(kind)value.type=kind; // write domain is authoritative; never trust the AI
          parameters[key]=value;
        }
        policy.actions=parameters;
      }
      if(policy.mode==='ask'){
        delete policy.approval;
        delete policy.expires_minutes;
      }else if(policy.mode==='agent'){
        policy.approval ||= 'human';
        if(policy.approval==='none')delete policy.expires_minutes;
        else policy.expires_minutes ??= 1440;
      }
      draft.action_policy=policy;
    }
    if (draft.prompt !== this._draft?.prompt) this._serverDependencies=null;
    this._commit(ensureResponseFields(draft));
  }
  _snapshot(){
    this._sync();
    const configuration=ensureResponseFields(this._draft);
    for(const name of ['api_token','api_key','token','password','secret','authorization','base_url']){
      if(Object.hasOwn(configuration,name))throw new Error(`Protected connection field ${name} cannot be stored in configuration JSON. Use the OpenRouter Configuration password field.`);
    }
    return configuration;
  }
  _openTab(tab){try{this._sync();if(tab!=='compare')this._lastEditorTab=tab;this._tab=tab;this._error='';this._render();if(tab==='generation')this._fetchModels();if(tab==='entities')void this._checkPromptDependencies();}catch(e){this._error=e.message;this._showError();}}
  _showError(){const message=this.shadowRoot.querySelector('#status-message');if(message){message.textContent=this._error;message.className='feedback-text save-feedback error';}else this._render();}
  async _validate(){try{const configuration=this._snapshot(),result=await this._ws(this._creating?'validate_new':'validate',this._creating?{configuration,...(this._pendingToken?{api_token:this._pendingToken}:{})}:{agent_id:this._agentId,configuration,...(this._pendingToken?{api_token:this._pendingToken}:{})});this._serverDependencies=result.prompt_dependencies||this._serverDependencies;this._validationMessage=this._creating?'Valid New-Agent Configuration. You Can Create the Agent.':`Valid configuration · ${result.changes?.length||0} changed top-level fields.`;if(this._serverDependencies?.missing?.length)this._validationMessage+=` Backtesting warning: ${this._serverDependencies.missing.join(', ')} not captured.`;this._message='';this._error='';this._render();return true;}catch(e){this._fail(e);return false;}}
  async _compare(){if(this._tab!=='compare')this._lastEditorTab=this._tab;if(await this._validate()){this._tab='compare';this._render();}}
  async _saveDraft(){if(this._creating){this._message='Create the agent before saving revision drafts. You can export your current setup as JSON.';this._render();return;}try{const configuration=this._snapshot();const result=await this._ws('draft_save',{agent_id:this._agentId,expected_hash:this._data.config_hash,configuration,...(this._savedDraftId?{draft_id:this._savedDraftId}:{})});this._savedDraftId=result.draft_id;this._drafts=(await this._ws('drafts',{agent_id:this._agentId})).drafts||[];this._message='Saved for later. This draft is not active and has not changed the agent.';this._error='';this._render();}catch(e){this._fail(e);}}
  async _loadDraft(){const id=this.shadowRoot.getElementById('draft-list')?.value;if(!id)return;try{const result=await this._ws('draft_get',{agent_id:this._agentId,draft_id:id});this._draft=clone(result.configuration);this._savedDraftId=id;this._restoreId=null;this._dirty=true;this._lastEditorTab=this._tab;this._tab='compare';this._error='';this._message=result.base_hash===this._data.config_hash?'Saved draft loaded.':'Draft is based on an older revision; review for conflicts before saving.';this._render();}catch(e){this._fail(e);}}
  async _apply(){if(!this._data)return;if(this._creating){await this._createAgent();return;}try{const configuration=this._snapshot();
      const changingKey=Boolean(this._pendingToken);
      const ok=await confirmWithHass(this,{title:'Activate Configuration',message:`Apply ${this._restoreId?'restored':'edited'} configuration for ${this._data.name}? ${changingKey?'The API key will be replaced. ':''}A new immutable revision will be created. Resolve existing approvals first.`,confirmLabel:'Save & Activate'});if(!ok)return;
      this._busy=true;this._render();await this._ws('apply',{agent_id:this._agentId,expected_hash:this._data.config_hash,configuration,...(this._pendingToken?{api_token:this._pendingToken}:{}),...(this._restoreId?{restore_revision_id:this._restoreId}:{}),message:this._pendingToken?(this._restoreId?'Restored configuration and replaced OpenRouter API key (redacted)':'Updated OpenRouter API key (redacted) and configuration via Studio'):(this._restoreId?'Restored previous configuration':'Updated via Configuration Studio')});
      this._pendingToken='';await this.loadAgent();this._message='Configuration activated as a new revision; the existing virtual device was preserved.';this._render();
    }catch(e){this._fail(e);}finally{this._busy=false;this._render();}}
  async _restore(id){try{this._sync();const revision=await this._ws('revision',{agent_id:this._agentId,revision_id:id});if(!await confirmWithHass(this,{title:'Preview Revision',message:`Preview v${revision.revision_no} for comparison? This replaces unsaved edits in the editor but will not activate the revision.`,confirmLabel:'Preview Revision'}))return;this._draft=clone(revision.snapshot);this._restoreId=id;this._dirty=true;this._lastEditorTab=this._tab;this._tab='compare';this._message='Revision loaded. Compare changes before restoring.';this._error='';this._render();}catch(e){this._fail(e);}}
  _export(){try{const data=this._snapshot();const blob=new Blob([pretty(data)],{type:'application/json'}),url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=`entitypilot-${(this._draft?.name||'agent').replace(/[^a-z0-9]+/gi,'-').toLowerCase()}-config.json`;link.click();URL.revokeObjectURL(url);}catch(e){this._fail(e);}}
  async _import(file){if(!file)return;try{const content=JSON.parse(await file.text());if(!content||typeof content!=='object'||Array.isArray(content))throw new Error('Expected JSON object');this._draft=ensureResponseFields({...clone(this._data.configuration),...content});this._restoreId=null;this._dirty=true;this._lastEditorTab=this._tab;this._tab='compare';this._message='Imported as an unsaved draft. Validate before applying.';this._error='';this._render();}catch(e){this._fail(e);}}
  async _startCreate(){
    if(this._busy)return;
    if(this._dirty&&!await confirmWithHass(this,{title:'Discard Unsaved Edits',message:'Discard unsaved edits to start a new agent?',confirmLabel:'Discard Edits',dangerous:true}))return;
    try{
      this._busy=true;this._error='';
      // A new agent always receives its own OpenRouter API key.
      this._pendingToken='';
      const {configuration}=await this._ws('template');
      if(!configuration||typeof configuration!=='object'||Array.isArray(configuration))throw new Error('Invalid generic agent template');
      this._creating=true;this._data={name:configuration.name,configuration:clone(configuration),active_revision:null};
      this._draft=ensureResponseFields(configuration);this._revisions=[];this._drafts=[];this._savedDraftId=null;
      this._restoreId=null;this._dirty=false;this._rawError='';this._tab='basics';this._schemaMode='form';
      this._modelRows=[];this._modelError='';this._modelSource='';this._modelSearch='';this._modelTier='all';this._modelPage=0;
      this._message='Generic draft loaded. Enter this agent’s OpenRouter API key, select a model and add at least one entity.';
    }catch(error){this._error=String(error.message||error);}
    finally{this._busy=false;this._render();}
  }
  async _cancelCreate(){
    if(this._dirty&&!await confirmWithHass(this,{title:'Discard New Agent',message:'Discard this unsaved new-agent configuration?',confirmLabel:'Discard',dangerous:true}))return;
    this._creating=false;this._pendingToken='';if(this._agentId)await this.loadAgent();else{this._data=null;this._draft=null;this._revisions=[];this._render();}
  }
  async _createAgent(){
    if(this._busy)return;
    try{
      const configuration=this._snapshot();
      await this._ws('validate_new',{configuration,...(this._pendingToken?{api_token:this._pendingToken}:{})});
      if(!this._pendingToken||this._pendingToken.length<5)throw new Error('Enter an OpenRouter API key for the new agent in OpenRouter Configuration.');
      if(!await confirmWithHass(this,{title:'Create Agent',message:`Create Agent ${configuration.name}? It will use its own OpenRouter API key. No actions run until the agent is executed.`,confirmLabel:'Create Agent'}))return;
      this._busy=true;this._render();
      const result=await this._ws('create',{api_token:this._pendingToken,configuration});
      this._pendingToken='';this._creating=false;this._agentId=result.agent_id;
      this._data=null;this._loaded=true;
      const agents=await this._ws('agents');this._agents=agents.agents||[];
      await this.loadAgent();
      this._message=`Created ${configuration.name}. A Home Assistant virtual device is associated with the new agent.`;
    }catch(error){this._error=String(error?.message||error);}
    finally{this._busy=false;this._render();}
  }
  async _fetchModels(force=false){
    const sourceId=this._creating?'new':this._agentId;
    if(!sourceId)return;
    try{this._sync();}catch(error){this._error=error.message;this._showError();return;}
    if(this._creating&&!this._pendingToken){this._modelError='Enter the OpenRouter API key, then select Search.';this._render();return;}
    if(!force&&this._modelSource===sourceId&&this._modelRows.length)return;
    this._modelLoading=true;this._modelError='';this._render();
    try{
      const result=await this._ws('models',{...(this._creating?{}:{agent_id:sourceId}),...(this._pendingToken?{api_token:this._pendingToken}:{})});
      this._modelRows=Array.isArray(result.models)?result.models:[];this._modelSource=sourceId;
      this._modelPage=0;
      if(!this._modelRows.length)this._modelError='No compatible structured-output models were returned by OpenRouter.';
    }catch(error){this._modelError=String(error?.message||error);}
    finally{this._modelLoading=false;this._render();}
  }
  _catalogEligibleRows(){
    const q=this._modelSearch.trim().toLowerCase(),required=requiredModelParameters(this._draft);
    return this._modelRows.filter(row=>required.every(parameter=>(row.supported||[]).includes(parameter))&&
      (this._modelTier==='all'||row.tier===this._modelTier)&&
      (!q||`${row.id} ${row.name}`.toLowerCase().includes(q)));
  }
  _priceDomain(key){
    const eligible=this._catalogEligibleRows();
    const samples=eligible.map(row=>Number(row[key+'_per_million']))
      .filter((value,i)=>eligible[i][key+'_per_million']!==null&&Number.isFinite(value)&&value>=0)
      .sort((a,b)=>a-b);
    if(!samples.length)return 1;
    // Upper tail folds into a visually meaningful overflow bin.
    const q95=samples[Math.floor((samples.length-1)*.95)];
    return Math.max(0.01,Math.ceil(q95*100)/100);
  }
  _priceHistogram(key,limit){
    const prices=this._catalogEligibleRows().map(row=>row[key+'_per_million'])
      .filter(v=>v!==null&&v!==undefined).map(Number).filter(Number.isFinite);
    const count=28,buckets=Array.from({length:count},()=>0);
    for(const value of prices)buckets[Math.min(count-1,Math.floor(value/limit*count))]++;
    const max=Math.max(1,...buckets);
    const current=this._priceRanges[key];
    return `<svg viewBox="0 0 420 92" preserveAspectRatio="none" aria-label="${key} token price distribution" role="img" width="100%" height="92">${buckets.map((count,i)=>{
      const x=i*15+2,height=count/max*78,y=88-height,lower=i/buckets.length*limit,upper=(i+1)/buckets.length*limit;
      const active=upper>=current.min&&(current.max===null||lower<=current.max);
      return `<rect x="${x}" y="${y.toFixed(2)}" width="12" height="${height.toFixed(2)}" rx="1" fill="var(--primary-color)" opacity="${active?'.95':'.27'}"/>`;
    }).join('')}</svg>`;
  }
  _priceRangePanel(key,title){
    const range=this._priceRanges[key],limit=this._priceDomain(key);
    const low=Math.min(limit,range.min),high=range.max===null?limit:Math.min(limit,range.max);
    // Numeric controls support precise values beyond the histogram's upper-tail cap.
    return `<div class="price-filter-item" data-price-item="${key}"><strong>${title}</strong><small>USD per 1M tokens · ${this._catalogEligibleRows().filter(r=>r[key+'_per_million']!==null).length} priced models</small>
      ${this._priceHistogram(key,limit)}
      ${typeof customElements!=='undefined'&&customElements.get('ha-slider')
        ?`<ha-slider range min="0" max="${limit}" step="${Math.max(.001,Number((limit/200).toFixed(4)))}" min-value="${low}" max-value="${high}" data-price-slider="${key}" label="${title} price range"></ha-slider>`
        :`<div class="price-slider-fallback"><label>Minimum<input type="range" data-price-fallback="min" data-price-key="${key}" min="0" max="${limit}" step="${Math.max(.001,Number((limit/200).toFixed(4)))}" value="${low}"></label><label>Maximum<input type="range" data-price-fallback="max" data-price-key="${key}" min="0" max="${limit}" step="${Math.max(.001,Number((limit/200).toFixed(4)))}" value="${high}"></label></div>`}
      <div class="price-input-pair"><label>Min (USD)<input data-price-bound="min" data-price-key="${key}" type="number" min="0" step="any" value="${range.min}" aria-label="Minimum ${title.toLowerCase()} price"></label><label>Max (USD)<input data-price-bound="max" data-price-key="${key}" type="number" min="0" step="any" value="${range.max??''}" placeholder="No maximum" aria-label="Maximum ${title.toLowerCase()} price"></label></div>
      <small>Leave Max empty for no upper limit. High-price outliers appear in the final histogram bar.</small></div>`;
  }
  _filteredModels(){
    const rows=this._catalogEligibleRows().filter(row=>
      ['prompt','completion'].every(key=>{
        const range=this._priceRanges[key],price=row[key+'_per_million'];
        return (range.min<=0&&range.max===null)||
          (price!==null&&price!==undefined&&Number(price)>=range.min&&
           (range.max===null||Number(price)<=range.max));
      })
    );
    const key=this._modelSort,sign=this._modelAscending?1:-1;
    rows.sort((a,b)=>{
      if(key==='context_length'||key==='prompt_per_million'||key==='completion_per_million'){
        const av=a[key]===null||a[key]===undefined?null:Number(a[key]),bv=b[key]===null||b[key]===undefined?null:Number(b[key]);
        if(av===null)return bv===null?0:1;if(bv===null)return -1;
        return sign*(av-bv)||a.id.localeCompare(b.id);
      }
      return sign*String(a[key]||'').localeCompare(String(b[key]||''))||a.id.localeCompare(b.id);
    });
    return rows;
  }
  _selectModel(modelId){
    try{
      this._sync();
      const row=this._modelRows.find(r=>r.id===modelId);
      if(!row)throw new Error('Unknown model selection');
      const required=requiredModelParameters(this._draft);
      const missing=required.filter(p=>!row.supported.includes(p));
      if(missing.length)throw new Error(`${row.name} does not declare support for ${missing.join(', ')}. Disable those settings in AI Model first.`);
      const draft=clone(this._draft);draft.model=modelId;
      if(row.tier==='free'||row.tier==='paid')draft.pricing=row.tier;
      draft.model_list='all';
      if(row.context_length>0)draft.model_context_length=row.context_length;
      this._commit(draft);this._message=`Selected ${row.name}. Model context length and pricing preference updated.`;this._error='';this._render();
    }catch(error){this._error=String(error.message||error);this._showError();}
  }
  _entityList(kind){const selected=this._draft[kind]||[];return `<div class="entity-picker" data-entity-group="${kind}"><h3>${kind==='state_entities'?'Current-state entities':'History entities'}</h3><p class="hint">${kind==='state_entities'?'Current Home Assistant states included in the request.':'Entities whose Recorder history is sampled over the configured time window.'}</p>
      <div class="chips">${selected.map(id=>`<span class="chip"><span title="${escapeHTML(id)}">${escapeHTML(id)}</span><button type="button" title="Remove ${escapeHTML(id)}" data-entity-remove="${escapeHTML(kind)}" data-entity-id="${escapeHTML(id)}">×</button></span>`).join('')||'<span class="muted">No Entities Selected</span>'}</div>
      <div class="entity-entry"><input type="search" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="entity-options-${kind}" placeholder="Search entity ID or friendly name" data-entity-search="${kind}" spellcheck="false"><button type="button" data-entity-add="${kind}">Add</button></div><div id="entity-options-${kind}" class="suggestions" role="listbox" hidden></div>
    </div>`;}
  _exampleResponse(){
    const result={status:'adjust',reason:'Preview only'};
    for(const [name,definition] of Object.entries(this._draft?.response_schema?.properties||{})){
      if(name in result)continue;
      result[name]=definition.type==='integer'||definition.type==='number'?0:definition.type==='boolean'?false:definition.type==='string'?'':null;
    }
    return result;
  }
  async _previewTemplate(key){
    try{
      const row=[...this.shadowRoot.querySelectorAll('[data-policy-row]')].find(el=>el.dataset.policyRow===key);
      const sampleText=row?.querySelector('[data-template-sample]')?.value;
      if(sampleText)this._templateSamples[key]=sampleText;
      const sample=JSON.parse(sampleText||'{}');
      this._touched=true;  // Read current template fields, even when not yet saved.
      const configuration=this._snapshot();
      const result=await this._ws('render_validate',{
        ...(!this._creating&&this._agentId?{agent_id:this._agentId}:{}),configuration,action_key:key,response:sample});
      this._templatePreviews[key]={valid:true,message:result.skipped?result.explanation:pretty(result.rendered_action),previewId:result.preview_id||null};
    }catch(error){this._templatePreviews[key]={valid:false,message:String(error?.message||error)};}
    this._render();
  }
  async _testExecution(key){
    try {
      const preview=this._templatePreviews[key];
      if(!preview?.valid||!preview.previewId)throw new Error('Render and Validate again before Test Execution');
      const confirmed=await confirmWithHass(this,{title:'Test Execution',
        message:`This will execute the validated Home Assistant action immediately.\n\n${preview.message}\n\nThis is a live action, not a simulation. It may change device states or invoke other service behavior.`,
        confirmLabel:'Execute Live Test',dangerous:true});
      if(!confirmed)return;
      const id=preview.previewId;
      this._templatePreviews[key]={...preview,previewId:null}; // cannot execute twice
      const result=await this._ws('test_execute',{preview_id:id});
      this._templatePreviews[key]={valid:true,message:`Test Execution completed. ${result.action} → ${result.target}. Resulting entity state: ${result.state_after??'not yet available'}.`};
      this._render();
    }catch(error){this._templatePreviews[key]={valid:false,message:String(error?.message||error)};this._render();}
  }
  async _deleteAgent(){
    if(this._creating||!this._agentId||!this._data||this._busy)return;
    const name=this._data.name;
    const confirmed=await confirmWithHass(this,{title:'Permanently Delete Agent',
      message:`Delete ${name}? The Home Assistant agent, stored configuration revisions, saved drafts, run history and private run payloads will be permanently removed. Other agents and helper entities will not be touched.`,
      expectedName:name,confirmLabel:'Delete Agent',dangerous:true});
    if(!confirmed)return;
    this._busy=true;this._render();
    try {
      await this._ws('delete',{agent_id:this._agentId,expected_hash:this._data.config_hash,confirm_name:name});
      this._agentId='';this._data=null;this._draft=null;this._loaded=false;this._revisions=[];this._drafts=[];this._templatePreviews={};this._templatePreviewTokens={};
      this._agents=(await this._ws('agents')).agents||[];
      this._message=`Agent ${name} was permanently deleted.`;
      this._error='';
    }catch(error){this._error=String(error?.message||error);}
    finally{this._busy=false;this._render();}
  }
  async _checkPromptDependencies(){
    if(!this._draft || !this._hass)return;
    const sequence=++this._dependencySeq;
    const configuration=this._draft;
    try{
      const report=await this._ws('prompt_dependencies',{
        prompt:configuration.prompt||'',
        state_entities:configuration.state_entities||[],
        history_entities:configuration.history_entities||[]});
      if(sequence!==this._dependencySeq)return;
      this._serverDependencies=report;
      if(this._tab==='entities' && (report?.dynamic_references?.length||report?.syntax_error||
        (report?.entities||[]).some(id=>!detectPromptEntities(configuration.prompt||'').includes(id))))this._render();
    }catch(error){
      if(sequence===this._dependencySeq){
        this._serverDependencies=null;
        // The local detector remains usable even if AST inspection is unavailable.
      }
    }
  }
  _includePromptDependencies(only=null){
    try{
      this._sync();
      const discovered=only?[only]:[...(this._serverDependencies?.entities||[]),...detectPromptEntities(this._draft?.prompt||'')];
      let configuration=this._draft;
      for(const id of new Set(discovered)){
        if(!(configuration.state_entities||[]).includes(id)&&!(configuration.history_entities||[]).includes(id))
          configuration=setEntityRange(configuration,id,'latest_state');
      }
      this._commit(configuration);
      this._serverDependencies=null;
      this._render();
    }catch(error){this._fail(error);}
  }
  _renderEntities(){
    const rows=entityRows(this._draft,this._hass?.states||{}),hasHistory=rows.some(v=>v.range==='shared_history');
    const discovered=new Set([...(this._serverDependencies?.entities||[]),...detectPromptEntities(this._draft.prompt||'')]);
    const configured=new Set(rows.map(row=>row.entity_id));
    const missing=[...discovered].filter(id=>!configured.has(id)).sort();
    const dynamic=this._serverDependencies?.dynamic_references||[];
    const diagnostics=this._serverDependencies?.syntax_error;
    const dependencySummary=`<div class="ep-dependency-summary" role="status"><div class="ep-help-row"><strong>Prompt Input Dependencies</strong>${helpLinkHTML('fields','reference_resolver','Reference resolver')}</div><p class="hint">EntityPilot inspects literal Jinja entity references without rendering the prompt. Newly detected literal Jinja entity references are automatically included as current-state inputs when you edit the prompt. Existing Recorder history selections are retained.</p>${missing.length?`<p class="ep-dependency-warning">${missing.length} prompt-referenced entit${missing.length===1?'y is':'ies are'} not configured as inputs. Normal operation may still work; historical replay may not.</p>`:'<p class="hint">All discovered literal references are included in configured inputs.</p>'}${dynamic.length?`<p class="ep-dependency-warning">Dynamic references need manual review: ${escapeHTML(dynamic.join(', '))}</p>`:''}${diagnostics?`<p class="ep-dependency-warning">Prompt syntax could not be fully analyzed: ${escapeHTML(diagnostics)}</p>`:''}${missing.length?'<button type="button" id="add-prompt-dependencies">Synchronize detected entities</button>':''}</div>`;
    const selected=this._draft.history_window||'-4h';
    const match=/^-(\d+(?:\.\d+)?)([hd])$/.exec(selected);
    let initialAmount=4,initialUnit='hours';
    if(match){
      const amount=Number(match[1]);
      if(match[2]==='d'){initialAmount=amount;initialUnit='days';}
      else if(amount<1&&Number.isInteger(amount*60)){initialAmount=amount*60;initialUnit='minutes';}
      else{initialAmount=amount;initialUnit='hours';}
    }
    const preset=HISTORY_PRESETS.some(item=>item.value===selected)?selected:'custom';
    const options=HISTORY_PRESETS.map(p=>`<option value="${p.value}" ${selected===p.value?'selected':''}>${p.label}</option>`).join('');
    return `<p class="hint">One table for latest Home Assistant state or Recorder history. Only the existing state_entities, history_entities and history_window fields are saved in JSON.</p>
      <div class="entity-picker"><div data-native-entity-selector class="ep-native-entity-host"></div><div class="entity-entry"><input type="search" autocomplete="off" role="combobox" placeholder="Find entities: bedroom co2" data-entity-search="unified" spellcheck="false"><button type="button" data-entity-add="unified">Add Entity</button></div><div id="entity-options-unified" class="suggestions" role="listbox" hidden></div>
      <div class="model-table-scroll"><table class="entity-table"><thead><tr><th>Entity ID</th><th>Friendly Name</th><th>Data Source</th><th>Origin</th><th>Remove</th></tr></thead><tbody>${rows.map(v=>{
        const unavailable=!this._hass?.states?.[v.entity_id]&&!this._hass?.entities?.[v.entity_id];
        return `<tr><td><code>${escapeHTML(v.entity_id)}</code>${unavailable?'<small class="entity-missing">Unavailable or missing — preserved</small>':''}</td><td>${escapeHTML(v.name)}</td>
        <td><select data-entity-range="${escapeHTML(v.entity_id)}" aria-label="Data Source for ${escapeHTML(v.entity_id)}"><option value="latest_state" ${v.range==='latest_state'?'selected':''}>Latest State</option><option value="shared_history" ${v.range==='shared_history'?'selected':''}>Shared History Range</option></select></td><td>${discovered.has(v.entity_id)?'<span class="ep-origin">Prompt Detected</span>':'<span class="hint">Manual</span>'}</td>
        <td><button type="button" data-entity-remove="unified" data-entity-id="${escapeHTML(v.entity_id)}" aria-label="Remove ${escapeHTML(v.entity_id)}">×</button></td></tr>`;}).join('')}${missing.map(id=>`<tr class="ep-detected-row"><td><code>${escapeHTML(id)}</code></td><td>${escapeHTML(this._hass?.states?.[id]?.attributes?.friendly_name||id)}</td><td><span class="hint">Not Included</span></td><td><span class="ep-origin">Prompt Detected</span></td><td><button type="button" data-include-prompt="${escapeHTML(id)}">Include</button></td></tr>`).join('')}${rows.length||missing.length?'':'<tr><td colspan="5">No Entities Selected</td></tr>'}</tbody></table></div></div>
      ${dependencySummary}<div class="history-panel ${hasHistory?'':'history-inactive'}"><div class="ep-help-row"><h4>Shared Recorder Time Range</h4>${helpLinkHTML('fields','recorder_time_range')}</div><p class="hint">${hasHistory?'All entities set to Shared History Range use this same interval.':'Select Shared History Range on an entity to enable Recorder history. The saved range is preserved meanwhile.'}</p>
        <div class="form-grid"><label class="form-field"><span>Relative Time Presets</span><select id="history-preset" ${hasHistory?'':'disabled'}>${options}<option value="custom" ${preset==='custom'?'selected':''}>Custom / advanced</option></select></label>
        <label class="form-field"><span>Custom Time Expression</span><input data-path="history_window" id="history-window" ${hasHistory?'':'disabled'} value="${escapeHTML(selected)}" placeholder="-4h or daily@22:00-06:00"><small>Supports -0.25h, -4h, -7d, today, yesterday, this_week, daily@22:00-06:00, or ISO start/end.</small></label></div>
        <div class="form-grid"><label class="form-field"><span>Custom Relative Amount</span><input type="number" id="history-amount" min="1" step="1" value="${escapeHTML(initialAmount)}" ${hasHistory?'':'disabled'}></label><label class="form-field"><span>Unit</span><select id="history-unit" ${hasHistory?'':'disabled'}><option value="minutes" ${initialUnit==='minutes'?'selected':''}>Minutes</option><option value="hours" ${initialUnit==='hours'?'selected':''}>Hours</option><option value="days" ${initialUnit==='days'?'selected':''}>Days</option></select></label></div><button id="history-set-relative" type="button" ${hasHistory?'':'disabled'}>Apply Custom Range</button>
      </div>`;
  }
  _renderSchema(){const schema=ensureResponseFields(this._draft).response_schema;let content='';
    if(this._schemaMode==='json')content=`<div class="hint">Advanced JSON Schema Editor. EntityPilot automatically restores protected status/reason fields on validation and save.</div><textarea spellcheck="false" data-native-code="yaml" data-json-editor aria-label="Response Schema JSON">${escapeHTML(this._rawError||pretty(schema))}</textarea>`;
    else {
      const nested=schema.type!=='object'||Array.isArray(schema.properties)||Array.isArray(schema.type)||Boolean(schema.oneOf||schema.anyOf||schema.allOf)||(schema.additionalProperties!==undefined&&typeof schema.additionalProperties==='boolean'&&schema.additionalProperties)||(schema.additionalProperties!==undefined&&typeof schema.additionalProperties==='object')||Object.values(schema.properties||{}).some(v=>!['string','number','integer','boolean',undefined].includes(v?.type)||v?.$ref||v?.oneOf||v?.anyOf||v?.allOf);
      if(nested)content=`<p class="hint">This schema contains nested or composite properties. Use JSON mode to edit advanced fields. Reserved fields are protected on save.</p><pre class="readonly">${escapeHTML(pretty(schema))}</pre>`;
      else {
        // A schema property must occupy exactly five grid cells even after
        // Home Assistant native inputs are mounted beside their HTML mirrors.
        // The protected property name is a *real* hidden field, never an
        // editable native text input (which previously broke the grid).
        const row=(key,def,system)=>`<div class="schema-row ${system?'system-row':''}" data-schema-row="${escapeHTML(key)}">
          <div class="schema-cell schema-cell-name">${system?`<strong class="system-name">${escapeHTML(key)}</strong><input type="hidden" data-schema-key value="${escapeHTML(key)}">`:`<input aria-label="Property Name" data-schema-key value="${escapeHTML(key)}">`}</div>
          <div class="schema-cell schema-cell-type"><select aria-label="Property Type" data-schema-type ${system?'disabled':''}>${['string','number','integer','boolean'].map(t=>`<option value="${t}" ${t===def.type?'selected':''}>${t}</option>`).join('')}</select></div>
          <div class="schema-cell schema-cell-required">${key==='reason'?`<label class="inline-check"><input type="checkbox" data-schema-required ${Number(def.minLength||0)>0?'checked':''}>Required</label>`:system?'<span class="schema-locked">Mandatory</span>':'<span class="schema-locked">Required by strict output</span>'}</div>
          <div class="schema-cell schema-cell-description"><input aria-label="Description" data-schema-description value="${escapeHTML(def.description||'')}" placeholder="Description"></div>
          <div class="schema-cell schema-cell-remove">${system?'<span class="schema-locked" title="System field cannot be removed">🔒</span>':`<button data-schema-remove="${escapeHTML(key)}" title="Remove Property" type="button">×</button>`}</div></div>`;
        const props=schema.properties||{};
        content=`<p class="hint">EntityPilot uses these reserved fields internally. The status field is always mandatory; the Reason checkbox controls whether its text must be nonempty. OpenRouter strict mode requires every field to appear in the JSON response.</p>
          <div class="schema-lane"><strong>System Fields</strong><small>Protected decision and explanation fields</small></div>
          <div class="schema-head">Property Name / Type / Required / Description</div>
          ${['status','reason'].map(key=>row(key,props[key],true)).join('')}
          <div class="schema-lane"><strong>Custom Response Fields</strong><small>Properties defined by this agent</small></div>
          ${Object.entries(props).filter(([key])=>!['status','reason'].includes(key)).map(([key,def])=>row(key,def,false)).join('')}
          <div class="toolbar"><button data-add-schema>Add Property</button></div>`;
      }
    }
    return `<div class="mode-toggle"><button type="button" data-schema-mode="form" class="${this._schemaMode==='form'?'active':''}">Fields</button><button type="button" data-schema-mode="json" class="${this._schemaMode==='json'?'active':''}">JSON</button></div>${content}`;
  }
  _renderPolicy(){const policy=this._draft.action_policy||{mode:'ask',actions:{}};
    const params=policy.actions&&!Array.isArray(policy.actions)?policy.actions:{};
    const fields=responseFields(this._draft.response_schema);
    const writableFields=fields.filter(field=>!['status','reason','changes'].includes(field.key));
    let html=`<div class="form-grid">
      ${select('Mode','action_policy.mode',policy.mode||'ask',[
        ['ask','Ask — Read-Only Recommendations'],['agent','Agent — Validated Actions']])}
      ${policy.mode==='agent'?select('Approval Process','action_policy.approval',policy.approval||'human',[
        ['human','Human Approval'],['none','No Approval — Automatic Execution']]):''}
      </div>
      ${policy.mode==='agent'&&(policy.approval||'human')==='human'?`<div class="deadline-control"><div class="ep-help-row"><strong>Approval Deadline</strong>${helpLinkHTML('fields','proposal_expiry')}</div><p class="hint">How long Human Approval remains available. Enter days, hours and minutes (1 hour to 7 days).</p>
      <div class="deadline-grid">${[['days','Days',deadlineParts(policy.expires_minutes??1440).days,7],['hours','Hours',deadlineParts(policy.expires_minutes??1440).hours,23],['minutes','Minutes',deadlineParts(policy.expires_minutes??1440).minutes,59]].map(([key,label,value,max])=>`<label class="form-field"><span>${label}</span><input type="number" min="0" max="${max}" step="1" data-approval-${key} value="${value}"></label>`).join('')}</div>
      <small id="approval-deadline-summary">${escapeHTML(deadlineLabel(policy.expires_minutes??1440))}</small></div>`:''}
      <div class="policy-effect" id="policy-effect" role="status"><span class="policy-effect-symbol" aria-hidden="true">ⓘ</span><div><strong>What This Configuration Does</strong><p class="hint">This information explains the effect of your selections and updates immediately when they change.</p><p id="policy-effect-text">${escapeHTML(policyEffect(policy.mode||'ask',policy.approval))}</p></div></div>
      <div class="ep-help-row"><h3>Allowed Actions</h3>${helpLinkHTML('fields','approval_process')}</div><p class="hint">Use a direct entity mapping or a Jinja action with a fixed service and target. All writes are validated locally.</p>`;
    if(Object.keys(params).length){
      html+='<p class="hint">Every mapped response field uses the same top-level <code>reason</code> explanation. Schema fields are read directly by name; no JSON pointers or changes arrays are supported.</p>';
      if(!fields.some(f=>f.key==='reason'&&f.kind==='text'))
        html+='<p class="hint policy-warning">Add a top-level <code>reason</code> string property in Response Schema before enabling writes.</p>';
    }
    for(const [key,def] of Object.entries(params)){
      if(def.type==='template'){
        const definition=def.allow||{},action=definition.actions?.[0]||'',entity=definition.entities?.[0]||'';
        const example=this._templateSamples[key]||pretty(this._exampleResponse());
        const preview=this._templatePreviews[key];
        html+=`<div class="action-card" data-policy-row="${escapeHTML(key)}"><div class="head"><strong>Jinja action · ${escapeHTML(key)}</strong><button type="button" class="danger" data-policy-remove="${escapeHTML(key)}">Remove</button></div>
          <div class="form-grid"><label class="form-field"><span>Action Name</span><input data-policy-key aria-label="Action key" value="${escapeHTML(key)}"></label>
          <label class="form-field"><span>Action Type</span><select data-policy-type aria-label="Action Type"><option value="entity">Direct entity value</option><option value="template" selected>Jinja action template</option></select></label></div>
          <label class="form-field"><span>Home Assistant YAML Action · Jinja2</span><textarea data-template-yaml data-native-code="yaml" spellcheck="false" placeholder="action: domain.service&#10;target:&#10;  entity_id: domain.target&#10;data:&#10;  value: {{ response.value }}">${escapeHTML(def.template||'')}</textarea></label>
          <div class="hint">Configured Service: <code>${escapeHTML(action)}</code> · Target: <code>${escapeHTML(entity)}</code> (derived from the template; no separate selector)</div>
          <div class="template-test"><details class="policy-details" ${preview?'open':''}><summary>Render &amp; Validate · Sample AI Response</summary><label class="form-field"><span>Sample AI Response · JSON (Not Saved)</span><textarea class="template-sample" data-native-code="yaml" data-template-sample spellcheck="false">${escapeHTML(example)}</textarea></label><button type="button" data-template-preview="${escapeHTML(key)}">Render &amp; Validate · No Execution</button>
          ${preview?`<div class="template-preview ${preview.valid?'valid':'invalid'}" role="status"><strong>${preview.valid?'Valid Preview — No Action Executed':'Validation Failed'}</strong><pre>${escapeHTML(preview.message)}</pre></div>${policy.mode==='agent'&&preview.valid&&preview.previewId?`<div class="template-execute"><button type="button" class="danger" data-template-test="${escapeHTML(key)}">Test Execution</button><small>Live Home Assistant action. Confirmation required; no OpenRouter model is used.</small></div>`:''}`:''}</details></div></div>`;
        continue;
      }
      const field=fields.find(x=>x.key===key);
      const expected=field?.kind||null;
      const actual=kindFromEntity(def.entity_id);
      const wrong=expected&&actual&&expected!==actual;
      const label=expected==='number'?'Number':expected==='text'?'Text':expected==='boolean'?'Boolean':'Unknown';
      const selectedTarget=def.entity_id||'';
      const targetName=this._hass?.states?.[selectedTarget]?.attributes?.friendly_name||this._hass?.entities?.[selectedTarget]?.name||selectedTarget;
      const availableFields=writableFields.filter(f=>f.key===key||!Object.hasOwn(params,f.key));
      const defined=availableFields.some(f=>f.key===key)?availableFields:[...availableFields,...fields.filter(f=>f.key===key)];
      let keyControl;
      if(defined.length){keyControl=`<select data-policy-key aria-label="Response Field / action key">${policyFieldOptions(defined,key,x=>x.key+(x.schemaType?' · '+x.schemaType:''))}</select>`;}
      else keyControl=`<input data-policy-key value="${escapeHTML(key)}" aria-label="Action key" placeholder="Configured parameter name">`;
      const keyHelp='Select a top-level response property. The field name is used directly to obtain the proposed value.';
      const typeLabel=`<div class="policy-inferred"><strong>Value type: ${escapeHTML(label)}</strong><small>Inferred from the response schema and compatible writable target.</small></div>`;
      const target=`<label class="form-field policy-target"><span>Target Entity</span><input type="hidden" data-policy-attr="entity_id" value="${escapeHTML(selectedTarget)}"><div class="target-current ${wrong?'target-invalid':''}" data-target-current>${selectedTarget?`<strong>${escapeHTML(targetName)}</strong><small>${escapeHTML(selectedTarget)}</small>`:'<span class="muted">No target selected</span>'}</div><input type="search" data-policy-target-search role="combobox" autocomplete="off" aria-expanded="false" aria-label="Search writable target entities" placeholder="Search compatible target entities…" ${expected?'':'disabled'}><div data-policy-target-options class="suggestions" role="listbox" hidden></div><small>${wrong?'<strong>Target type conflicts with the response schema. Select a compatible target before saving.</strong>':expected?`Compatible domains: ${escapeHTML(WRITE_DOMAINS[expected]?.join(', ')||'none')}. Current target is preserved if unavailable.`:'Choose a scalar schema field to see compatible targets.'}</small></label>`;
      const basic=`<div class="form-grid"><label class="form-field"><span>Response Field</span>${keyControl}<small>${escapeHTML(keyHelp)}</small></label><label class="form-field"><span>Action Type</span><select data-policy-type aria-label="Action Type"><option value="entity" selected>Direct entity value</option><option value="template">Jinja action template</option></select></label></div>${target}${typeLabel}`;
      let validations='';
      if(expected==='number')validations=`<div class="form-grid">${['min','max','max_delta'].map(f=>`<label class="form-field"><span>${{min:'Minimum allowed value',max:'Maximum allowed value',max_delta:'Maximum change per execution'}[f]}</span><input type="number" step="any" data-policy-attr="${f}" value="${escapeHTML(def[f]??'')}" placeholder="Required"></label>`).join('')}</div><p class="hint">All three numeric limits are required; Home Assistant entity min/max/step are also checked at execution.</p>`;
      if(expected==='text')validations=`<div class="form-grid"><label class="form-field"><span>Minimum Length</span><input type="number" min="0" max="255" data-policy-attr="min_length" value="${escapeHTML(def.min_length??0)}"></label><label class="form-field"><span>Maximum Length</span><input type="number" min="0" max="255" data-policy-attr="max_length" value="${escapeHTML(def.max_length??255)}"></label><label class="form-field"><span>Regular Expression (Optional)</span><input data-policy-attr="pattern" value="${escapeHTML(def.pattern??'')}" placeholder="e.g. .+"><small>Python regex, full-value match. Examples: <code>.+</code> nonempty text; <code>[A-Za-z ]+</code> letters/spaces; <code>[0-9]{4}</code> four digits. Up to 200 characters.</small></label><label class="form-field"><span>Allowed Values (Optional)</span><input data-policy-attr="allowed_values" value="${escapeHTML(Array.isArray(def.allowed_values)?def.allowed_values.join(', '):'')}" placeholder="OK, WARN, ERROR"><small>Comma-separated exact values. Define a regex, allowed values, or both; if both, both must match.</small></label></div>`;
      if(expected==='boolean')validations='<p class="hint">Boolean values must be JSON true or false. The backend verifies the existing on/off state before writing.</p>';
      html+=`<div class="action-card" data-policy-row="${escapeHTML(key)}"><div class="head"><strong>Action: ${escapeHTML(key)}</strong><button type="button" class="danger" data-policy-remove="${escapeHTML(key)}">Remove</button></div>${basic}${validations}</div>`;
    }
    if(!Object.keys(params).length)html+='<p class="hint">No allowed actions yet. Adding an action does not enable writes; activate and validate the policy explicitly.</p>';
    return html+`<div class="toolbar"><button type="button" data-add-policy>Add Direct Entity Change</button><button type="button" data-add-template>Add Jinja Action Template</button></div><p class="hint">Jinja actions use fixed, administrator-allowlisted services and targets. The AI supplies only data. Use manual approval for physical device actions. Every preview is read-only.</p>`;
  }
  _renderGeneration(){
    const settings=this._draft||{},values=settings.generation_values||{},sampling=settings.sampling||{};
    const filtered=this._filteredModels(),pageSize=25,pages=Math.max(1,Math.ceil(filtered.length/pageSize));
    const page=Math.min(Math.max(this._modelPage,0),pages-1),visible=filtered.slice(page*pageSize,(page+1)*pageSize);
    const required=requiredModelParameters(settings);
    const money=v=>v===null||v===undefined?'—':Number(v).toLocaleString(undefined,{maximumFractionDigits:5});
    const headings=[['name','Name'],['tier','Tier'],['context_length','Context'],['prompt_per_million','Input (USD / 1M)'],['completion_per_million','Output (USD / 1M)']];
    let table=`<section class="model-catalog" aria-label="OpenRouter Account credentials"><div class="model-catalog-head"><div><h4>OpenRouter Account</h4><p class="hint">The key is configured separately for this agent. It is never included in configuration exports, drafts, revision history or comparison views.</p></div></div>
      <label class="form-field"><span>${this._creating?'OpenRouter API Key (Required)':'Replace OpenRouter API Key (Optional)'}</span><input id="openrouter-token" type="password" autocomplete="new-password" spellcheck="false" placeholder="${this._creating?'Paste This Agent’s OpenRouter API Key':escapeHTML(this._data?.api_key_hint||'Leave Blank to Keep Existing Key')}"><small>${helpLinkHTML('fields','api_key','Obtain an API key')} · Each agent has its own credential. Replacement is saved only with Save &amp; Activate; it cannot be recovered from Studio.</small></label>
    </section><section class="model-catalog" aria-label="OpenRouter model selection"><div class="model-catalog-head"><div><h4>OpenRouter Model Catalog</h4><p class="hint">Select a model for structured JSON responses. Prices are OpenRouter estimates in USD per million tokens, not license terms.</p></div></div>
      <div class="model-filters"><label class="form-field"><span>Search Models</span><input id="model-search" type="search" placeholder="Filter by name or model ID" autocomplete="off" value="${escapeHTML(this._modelSearch)}"></label><label class="form-field"><span>Pricing Tier</span><select id="model-tier">${[['all','All'],['free','Free'],['paid','Paid'],['unknown','Unknown']].map(([v,t])=>`<option value="${v}" ${this._modelTier===v?'selected':''}>${t}</option>`).join('')}</select></label><button id="refresh-models" type="button" aria-label="Search OpenRouter Model Catalog" title="Get the latest OpenRouter models and apply these filters" ${this._modelLoading?'disabled':''}>${this._modelLoading?'Searching…':'⌕ Search'}</button></div>
      <details class="price-filter-details" ${this._priceDetailsOpen?'open':''}><summary>Price range · Input and Output (USD / 1M tokens)</summary><div class="price-filter-grid">${this._priceRangePanel('prompt','Input tokens')}${this._priceRangePanel('completion','Output tokens')}</div><div class="price-actions"><button id="reset-model-prices" type="button">Reset price filters</button><span>Both ranges must match (AND). Unknown prices are excluded only when a range is active.</span></div></details>
      <div class="selected-model"><span>Selected Model</span><strong>${escapeHTML(settings.model||'Choose a model below')}</strong></div>
      ${this._modelRows.length&&settings.model&&this._modelRows.some(row=>row.id===settings.model)?(()=>{const current=this._modelRows.find(row=>row.id===settings.model);const missing=required.filter(parameter=>!current.supported.includes(parameter));return missing.length?`<div class="model-warning" role="alert">The selected model does not support: <strong>${escapeHTML(missing.join(', '))}</strong>. Turn off those generation options or select a compatible model. Validation and saving are blocked until corrected.</div>`:'';})():''}
      ${this._modelRows.length&&settings.model&&!this._modelRows.some(row=>row.id===settings.model)?`<div class="model-warning" role="alert">The selected model <strong>${escapeHTML(settings.model)}</strong> is not present in the returned structured-output model catalog. Choose a listed model before saving.</div>`:''}
      ${this._modelRows.length?`<p class="hint">Showing only models supporting ${escapeHTML(required.join(', '))}. Changing an Include checkbox refreshes the compatible model list.</p>`:''}
      ${this._modelLoading?'<p class="hint">Retrieving model catalog from OpenRouter…</p>':''}
      ${this._modelError?`<p class="model-warning" role="status">${escapeHTML(this._modelError)} The currently selected model is unchanged. You can set a model ID under Complete JSON.</p>`:''}
      <div class="model-table-scroll"><table class="model-table"><thead><tr><th scope="col">Choose</th>${headings.map(([key,label])=>`<th scope="col"><button class="sort" type="button" data-model-sort="${key}" aria-label="Sort by ${label}">${label} ${this._modelSort===key?(this._modelAscending?'▲':'▼'):'↕'}</button></th>`).join('')}</tr></thead><tbody>
      ${visible.map(row=>{const chosen=row.id===settings.model,missing=[];return `<tr class="${chosen?'selected':''}" data-model-row="${escapeHTML(row.id)}"><td><button type="button" class="${chosen?'selected-choice':''}" data-model-select="${escapeHTML(row.id)}" aria-pressed="${chosen}" ${missing.length?'disabled':''} title="${missing.length?'Missing supported parameters: '+escapeHTML(missing.join(', ')):'Use this model'}">${chosen?'✓ Selected':'Select'}</button></td><td><div class="model-name"><strong>${escapeHTML(row.name)}</strong><a href="https://openrouter.ai/${row.id.split('/').map(encodeURIComponent).join('/')}" target="_blank" rel="noopener noreferrer" title="Open ${escapeHTML(row.name)} on OpenRouter" aria-label="Open model details for ${escapeHTML(row.name)} on OpenRouter"><ha-icon icon="mdi:open-in-new" aria-hidden="true"></ha-icon></a></div><small>${escapeHTML(row.id)}</small>${missing.length?`<small class="model-incompatible">Incompatible: ${escapeHTML(missing.join(', '))}</small>`:''}</td><td><span class="model-tier ${escapeHTML(row.tier)}">${escapeHTML(row.tier)}</span></td><td>${row.context_length?Number(row.context_length).toLocaleString():'—'}</td><td>${money(row.prompt_per_million)}</td><td>${money(row.completion_per_million)}</td></tr>`;}).join('')||`<tr><td colspan="6" class="empty-models">${this._modelLoading?'Loading models…':this._modelRows.length?'No compatible models match the selected generation options and filters.':'Model list unavailable. Select Search to load models.'}</td></tr>`}</tbody></table></div>
      <div class="model-pagination"><span>${filtered.length} compatible models · Page ${page+1} / ${pages}</span><div><button type="button" data-model-page="prev" ${page===0?'disabled':''}>Previous</button><button type="button" data-model-page="next" ${page>=pages-1?'disabled':''}>Next</button></div></div></section>`;
    const rows=[['temperature','Temperature',0,2,.05,'Higher values can produce more varied outputs.'],['top_p','Top-p',0,1,.01,'Nucleus probability limit.'],['top_k','Top-k',0,200,1,'Candidate-token limit (model-dependent).']];
    table+=`<section class="model-parameters"><div class="model-parameters-head"><h4>Generation Settings</h4><p class="hint">Only checked parameters are sent to OpenRouter. Unchecked values remain saved for later.</p></div><div class="model-parameter-grid">`;
    for(const [key,label,min,max,step,help] of rows){const enabled=sampling[key]!==null&&sampling[key]!==undefined;
      table+=`<div class="model-parameter"><label class="inline-check"><input data-sample-enabled="${key}" type="checkbox" ${enabled?'checked':''}>Include ${escapeHTML(label)}</label><div class="slider-control"><input aria-label="${escapeHTML(label)} value" type="range" data-sample-value="${key}" min="${min}" max="${Math.max(max,Number(values[key]??sampling[key]??SAMPLE[key])||max)}" step="${step}" value="${escapeHTML(values[key]??sampling[key]??SAMPLE[key])}"><output data-slider-output="${key}">${escapeHTML(values[key]??sampling[key]??SAMPLE[key])}</output></div><small>${escapeHTML(help)}</small></div>`;
    }
    table+=`<div class="model-parameter"><label class="inline-check"><input data-reasoning-enabled type="checkbox" ${settings.reasoning&&settings.reasoning!=='off'?'checked':''}>Include Reasoning</label><select aria-label="Reasoning Effort" data-reasoning-effort>${['low','medium','high'].map(v=>`<option value="${v}" ${(values.reasoning||settings.reasoning||'medium')===v?'selected':''}>${v}</option>`).join('')}</select><small>Only if supported by the model.</small></div></div></section>`;
    return table;
  }
  _renderSettings(){const d=this._draft;return `<p class="hint">Recorder, retention and network options. Advanced JSON is available for uncommon or nested settings.</p><div class="form-grid">
    ${num('Run Retention (Days)','run_history_retention_days',d.run_history_retention_days??30,1,90)}
    ${num('Connection Timeout (Seconds)','connect_timeout',d.connect_timeout??30,1,120)}
    ${num('Response Timeout (Seconds)','response_timeout',d.response_timeout??120,5,900)}
    ${num('Retry Attempts','max_retries',d.max_retries??1,0,5)}
    ${num('Delay Between Retries (Seconds)','retry_delay',d.retry_delay??5,0,30)}
    </div>`;}
  _renderEditor(){if(!this._data)return '';
    // The editor is intentionally organized as a set of clearly titled, bordered
    // form groups, consistent with the native Agent Console status panels.
    const group=(title,summary,html)=>`<section class="form-section"><div class="section-heading"><div><h3>${escapeHTML(title)}</h3>${summary?`<p class="hint">${escapeHTML(summary)}</p>`:''}</div>${helpLinkHTML('studio',this._tab)}</div><div class="section-body">${html}</div></section>`;
    switch(this._tab){
      case 'basics':return group('Agent Identity','Name and description of this Home Assistant agent.',`<div class="form-grid">${text('Agent Name','name',this._draft.name||'')}${input('Description','description',this._draft.description||'',{kind:'textarea',help:'Optional description of the agent and its purpose (maximum 500 characters).'})}</div>${this._creating?'':`<div class="general-delete"><p class="hint">Permanently delete this agent and its local EntityPilot history. This cannot be undone.</p><button type="button" class="danger" id="delete-agent" ${this._busy?'disabled':''}>Delete Agent</button></div>`}`);
      case 'prompt':return group('Prompt','Instructions sent with every analysis request.',input('Analysis Instruction','prompt',this._draft.prompt||'',{kind:'textarea',help:'Jinja-supported instructions supplied to OpenRouter. Define input expectations and output constraints here.'}));
      case 'entities':return group('Entity sources','Choose each entity once and select its data source. Entity IDs remain unchanged in JSON.',this._renderEntities());
      case 'schema':return group('Response Contract','Define structured outputs. Use JSON mode for nested schemas.',this._renderSchema());
      case 'policy':return group('Approval & Actions','Ask provides read-only recommendations. Agent can process validated actions with or without Human Approval.',this._renderPolicy());
      case 'generation':return group('OpenRouter Configuration','Configure the OpenRouter connection, choose an AI model, and tune optional generation parameters.',this._renderGeneration());
      case 'settings':return group('Advanced Agent Settings','History retention and network behavior.',this._renderSettings());
      case 'advanced':return group('Complete Configuration JSON','Import or export the full credential-free configuration here. Validate before activation.',`<div class="toolbar"><button type="button" id="export">Export JSON</button><label class="file-label" for="import">Import JSON</label><input hidden type="file" id="import" accept="application/json,.json"></div><textarea spellcheck="false" data-native-code="yaml" data-editor-size="complete" data-json-editor aria-label="Complete agent JSON">${escapeHTML(this._rawError||pretty(this._draft))}</textarea>`);
      case 'compare':return group('Review Changes','Compare the working configuration with the currently active revision before saving.',`<button type="button" data-return-editor>← Back to Editor</button>${this._renderDiff()}`);
      default:return '';
    }
  }
  _renderDiff(){const before=this._data?.configuration||{},after=this._draft||{};const keys=[...new Set([...Object.keys(before),...Object.keys(after)])].sort().filter(key=>!same(before[key],after[key]));
    if(!keys.length)return `<p class="hint">No configuration-field changes.${this._pendingToken?' The OpenRouter API key will be updated (value hidden).':''}</p>`;
    let html=`${this._pendingToken?'<p class="hint">The OpenRouter API key will also be replaced. Its value is never shown in comparisons.</p>':''}<p class="hint">Git-style comparison against the active configuration. <strong>Red (−)</strong> is removed; <strong>green (+)</strong> is added. No changes are active until saved.</p><div class="mode-toggle"><button data-diff-mode="unified" class="${this._diffMode==='unified'?'active':''}">Unified</button><button data-diff-mode="side" class="${this._diffMode==='side'?'active':''}">Side by Side</button></div>`;
    for(const key of keys){const removed=key in before?lines(before[key]):'',added=key in after?lines(after[key]):'';
      const chunks=diffLines(removed,added);
      const formattedLines=lines=>lines.map(line=>`<div class="code-line ${line.kind}"><span class="sign">${line.kind==='add'?'+':line.kind==='remove'?'-':' '}</span><span class="code-text">${escapeHTML(line.text)}</span></div>`).join('');
      const countAdd=chunks.filter(l=>l.kind==='add').length,countRem=chunks.filter(l=>l.kind==='remove').length;
      html+=`<div class="diff-block"><header><strong>${escapeHTML(names[key]||key)}</strong><span class="add-count">+${countAdd}</span><span class="remove-count">−${countRem}</span></header>`;
      if(this._diffMode==='unified')html+=`<div class="code-diff">${formattedLines(chunks)}</div>`;
      else {const left=chunks.filter(l=>l.kind!=='add'),right=chunks.filter(l=>l.kind!=='remove');html+=`<div class="diff-columns"><div><div class="diff-caption">Active · before</div><div class="code-diff">${formattedLines(left)}</div></div><div><div class="diff-caption">Draft · after</div><div class="code-diff">${formattedLines(right)}</div></div></div>`;}
      html+='</div>';
    }
    return html;
  }
  _entitySuggestions(kind,query){const container=this.shadowRoot.getElementById('entity-options-'+kind),search=this.shadowRoot.querySelector(`[data-entity-search="${kind}"]`);if(!container||!search)return;
    const suggestions=entityMatches(this._hass,query,[...(this._draft.state_entities||[]),...(this._draft.history_entities||[])]);this._entityFocus=kind;this._entityPick=-1;
    container.innerHTML=suggestions.map((v,i)=>`<button type="button" role="option" aria-selected="false" data-entity-choice="${escapeHTML(v.id)}" data-entity-kind="${kind}"><span>${escapeHTML(v.title)}</span><small>${escapeHTML(v.id)}</small></button>`).join('')||'<div class="hint">No matching entities. A complete entity ID can still be entered.</div>';
    container.hidden=false;search.setAttribute('aria-expanded','true');
  }
  _addEntity(kind,id){const value=id.trim();if(!ENTITY_ID.test(value))throw new Error('Enter a valid entity ID, for example sensor.room_co2');if(![...(this._draft.state_entities||[]),...(this._draft.history_entities||[])].includes(value))this._commit(setEntityRange(this._draft,value,'latest_state'));this._entityFocus='';this._render();this.shadowRoot.querySelector(`[data-entity-search="${kind}"]`)?.focus();}
  async _discard(){if(this._creating){this._startCreate();return;}if((this._dirty||this._touched||this._restoreId)&&!await confirmWithHass(this,{title:'Discard Edits',message:'Discard your unsaved changes and reload the active configuration? Saved drafts and active revisions will not be deleted.',confirmLabel:'Discard Edits',dangerous:true}))return;this.loadAgent();}
  _removeEntity(kind,id){this._commit(removeEntity(this._draft,id));this._render();}
  _markEdited(){this._validationMessage='';const feedback=this.shadowRoot.querySelector('#validation-feedback');if(feedback)feedback.textContent='';const pill=this.shadowRoot.querySelector('.status-pill');if(pill){pill.classList.remove('sync');pill.classList.add('dirty');pill.textContent='● Unsaved Changes';}}
  _policyTargetSuggestions(row,query){
    const container=row.querySelector('[data-policy-target-options]'),search=row.querySelector('[data-policy-target-search]');
    const key=row.querySelector('[data-policy-key]')?.value;
    const field=responseFields(this._draft.response_schema).find(x=>x.key===key);
    const original=this._draft.action_policy?.actions?.[row.dataset.policyRow]||{};
    const expected=field?.kind;
    const current=row.querySelector('[data-policy-attr="entity_id"]')?.value||'';
    const matches=writableEntityMatches(this._hass,query,expected,current);
    container.innerHTML=matches.map(v=>`<button type="button" role="option" data-policy-target-choice="${escapeHTML(v.id)}"><span>${escapeHTML(v.title)}</span><small>${escapeHTML(v.id)}</small></button>`).join('')||'<div class="hint">No compatible writable entities found.</div>';
    container.hidden=false;search.setAttribute('aria-expanded','true');
  }
  _policySelectTarget(row,id){
    this._sync();const old=row.dataset.policyRow;
    const selectedKey=row.querySelector('[data-policy-key]')?.value||old;
    const draft=clone(this._draft),definition=draft.action_policy.actions?.[selectedKey];
    if(!definition)throw new Error('Action key not found; reload the editor');
    const newKind=kindFromEntity(id);if(!newKind)throw new Error('Target does not support EntityPilot writes');
    const field=responseFields(draft.response_schema).find(x=>x.key===selectedKey);
    if(field?.kind!==newKind)throw new Error('Target type is incompatible with this response field');
    const oldKind=kindFromEntity(definition.entity_id)||definition.type;
    if(oldKind!==newKind){
      for(const k of ['min','max','max_delta','min_length','max_length','pattern','allowed_values'])delete definition[k];
    }
    definition.entity_id=id;definition.type=newKind;
    // Policy rows must each explicitly select a target; no fabricated defaults.
    this._commit(draft);this._render();
  }
  _attach(){const root=this.shadowRoot;
    root.getElementById('new-agent')?.addEventListener('click',()=>this._creating?this._cancelCreate():this._startCreate());
    root.getElementById('agent')?.addEventListener('change',async e=>{if(this._dirty&&!await confirmWithHass(this,{title:'Switch Agent',message:'Discard unsaved changes and switch agents?',confirmLabel:'Switch Agent',dangerous:true})){this._render();return;}this._creating=false;this._agentId=e.target.value;this._tab='basics';this.loadAgent();});
    root.querySelectorAll('[data-tab]').forEach(node=>node.addEventListener('click',()=>this._openTab(node.dataset.tab)));
    root.querySelector('[data-return-editor]')?.addEventListener('click',()=>this._openTab(this._lastEditorTab||'basics'));
    root.getElementById('toggle-history')?.addEventListener('click',()=>{this._historyOpen=!this._historyOpen;this._render();});
    root.querySelectorAll('[data-path],[data-json-editor],[data-sample-enabled],[data-sample-value],[data-reasoning-enabled],[data-reasoning-effort],[data-schema-row] input,[data-schema-row] select,[data-schema-additional],[data-policy-row] input,[data-policy-row] select,[data-template-yaml],[data-template-limits],[data-template-action],[data-template-entity]').forEach(node=>{
      node.addEventListener('input',()=>{this._touched=true;this._rawError='';this._markEdited();});node.addEventListener('change',()=>{this._touched=true;this._markEdited();});
    });
    root.querySelectorAll('[data-approval-days],[data-approval-hours],[data-approval-minutes]').forEach(node=>{
      const update=()=>{this._touched=true;this._markEdited();const summary=root.getElementById('approval-deadline-summary');if(!summary)return;
        try{summary.textContent=deadlineLabel(deadlineMinutes(root.querySelector('[data-approval-days]').value,root.querySelector('[data-approval-hours]').value,root.querySelector('[data-approval-minutes]').value));}
        catch(error){summary.textContent=error.message;}
      };
      node.addEventListener('input',update);node.addEventListener('change',update);
    });
    root.querySelectorAll('[data-path="action_policy.mode"],[data-path="action_policy.approval"]').forEach(node=>node.addEventListener('change',()=>{
      try{this._sync();this._render();}catch(error){this._fail(error);}
    }));
    root.querySelectorAll('[data-sample-enabled],[data-reasoning-enabled]').forEach(node=>node.addEventListener('change',()=>{
      try{this._sync();this._modelPage=0;this._render();}
      catch(error){this._fail(error);}
    }));
    root.querySelectorAll('[data-schema-mode]').forEach(node=>node.addEventListener('click',()=>{try{this._sync();this._schemaMode=node.dataset.schemaMode;this._render();}catch(e){this._error=e.message;this._showError();}}));
    root.querySelectorAll('[data-diff-mode]').forEach(node=>node.addEventListener('click',()=>{this._diffMode=node.dataset.diffMode;this._render();}));
    root.getElementById('openrouter-token')?.addEventListener('input',event=>{
      this._pendingToken=event.target.value;
      this._modelRows=[];this._modelSource='';this._modelError='';
      this._dirty=true;this._markEdited();
    });
    root.getElementById('refresh-models')?.addEventListener('click',()=>this._fetchModels(true));
    root.getElementById('model-search')?.addEventListener('input',event=>{
      const control=event.target,start=control.selectionStart,end=control.selectionEnd;
      try{this._sync();}catch(error){this._error=error.message;this._showError();return;}this._modelSearch=control.value;this._modelPage=0;this._render();
      const next=this.shadowRoot.getElementById('model-search');next?.focus();
      try{next?.setSelectionRange(start,end);}catch(_){}
    });
    root.getElementById('model-tier')?.addEventListener('change',event=>{try{this._sync();}catch(error){this._fail(error);return;}this._modelTier=event.target.value;this._modelPage=0;this._render();});
    root.querySelectorAll('[data-price-slider]').forEach(slider=>slider.addEventListener('change',()=>{
      try{this._sync();}catch(error){this._fail(error);return;}
      const key=slider.dataset.priceSlider,domain=this._priceDomain(key);
      const low=Number(slider.minValue),high=Number(slider.maxValue);
      if(!Number.isFinite(low)||!Number.isFinite(high))return;
      this._priceRanges[key]={min:Math.max(0,Math.min(low,high)),max:high>=domain-0.00001?null:Math.max(low,high)};
      this._modelPage=0;this._render();
    }));
    root.querySelectorAll('[data-price-key][data-price-bound]').forEach(input=>input.addEventListener('change',()=>{
      try{this._sync();}catch(error){this._fail(error);return;}
      const key=input.dataset.priceKey,range={...this._priceRanges[key]};
      const value=input.value.trim()===''?null:Number(input.value);
      if(value!==null&&(!Number.isFinite(value)||value<0)){this._modelError='Enter a nonnegative USD price.';this._render();return;}
      range[input.dataset.priceBound]=value===null&&input.dataset.priceBound==='min'?0:value;
      if(range.max!==null&&range.max<range.min){this._modelError='Maximum token price must be at least the minimum.';this._render();return;}
      this._modelError='';this._priceRanges[key]=range;this._modelPage=0;this._render();
    }));
    root.querySelectorAll('[data-price-fallback]').forEach(slider=>slider.addEventListener('change',()=>{
      try{this._sync();}catch(error){this._fail(error);return;}
      const key=slider.dataset.priceKey,bound=slider.dataset.priceFallback;
      const range={...this._priceRanges[key]},value=Number(slider.value);
      range[bound]=bound==='max'&&value>=this._priceDomain(key)-.00001?null:value;
      if(range.max!==null&&range.max<range.min){
        if(bound==='min')range.max=range.min;else range.min=range.max;
      }
      this._priceRanges[key]=range;this._modelPage=0;this._render();
    }));
    root.getElementById('reset-model-prices')?.addEventListener('click',()=>{try{this._sync();}catch(error){this._fail(error);return;}this._priceRanges={prompt:{min:0,max:null},completion:{min:0,max:null}};this._modelError='';this._modelPage=0;this._render();});
    root.querySelector('.price-filter-details')?.addEventListener('toggle',e=>{this._priceDetailsOpen=e.target.open;});
    root.querySelectorAll('[data-model-sort]').forEach(button=>button.addEventListener('click',()=>{
      try{this._sync();}catch(error){this._fail(error);return;}const key=button.dataset.modelSort;if(this._modelSort===key)this._modelAscending=!this._modelAscending;
      else{this._modelSort=key;this._modelAscending=true;}this._modelPage=0;this._render();
    }));
    root.querySelectorAll('[data-model-page]').forEach(button=>button.addEventListener('click',()=>{
      try{this._sync();}catch(error){this._fail(error);return;}this._modelPage+=button.dataset.modelPage==='next'?1:-1;this._render();
    }));
    root.querySelectorAll('[data-model-select]').forEach(button=>button.addEventListener('click',()=>this._selectModel(button.dataset.modelSelect)));

    root.querySelector('[data-add-schema]')?.addEventListener('click',()=>{try{this._sync();const draft=clone(this._draft);draft.response_schema??={type:'object',properties:{},required:[],additionalProperties:false};draft.response_schema.properties??={};let n=1;while(draft.response_schema.properties[`field_${n}`])n++;draft.response_schema.properties[`field_${n}`]={type:'string'};this._commit(draft);this._render();}catch(e){this._fail(e);}});
    root.querySelectorAll('[data-schema-remove]').forEach(node=>node.addEventListener('click',()=>{try{this._sync();const draft=clone(this._draft),key=node.closest('[data-schema-row]')?.querySelector('[data-schema-key]')?.value.trim()||node.dataset.schemaRemove;if(['status','reason'].includes(key))throw new Error('System fields cannot be removed');delete draft.response_schema.properties[key];draft.response_schema.required=(draft.response_schema.required||[]).filter(x=>x!==key);this._commit(draft);this._render();}catch(e){this._fail(e);}}));
    root.querySelector('[data-add-policy]')?.addEventListener('click',()=>{try{this._sync();const draft=clone(this._draft);draft.action_policy??={mode:'ask',actions:{}};draft.action_policy.actions??={};const unused=responseFields(draft.response_schema).find(f=>!['status','reason','changes'].includes(f.key)&&!Object.hasOwn(draft.action_policy.actions,f.key));if(!unused)throw new Error('Add a writable scalar response property in Response Schema before adding an action.');draft.action_policy.actions[unused.key]={entity_id:'',type:unused.kind};this._commit(draft);this._render();}catch(e){this._fail(e);}});
    root.querySelectorAll('[data-policy-remove]').forEach(node=>node.addEventListener('click',async ()=>{try{if(!await confirmWithHass(this,{title:'Remove Action',message:`Remove action ${node.dataset.policyRemove} from the working configuration? The active agent is unchanged until you save.`,confirmLabel:'Remove',dangerous:true}))return;this._sync();const draft=clone(this._draft);delete draft.action_policy.actions[node.dataset.policyRemove];this._commit(draft);this._render();}catch(e){this._fail(e);}}));
    root.querySelectorAll('[data-policy-type]').forEach(typeSelect=>typeSelect.addEventListener('change',()=>{
      try{
        const row=typeSelect.closest('[data-policy-row]'),old=row.dataset.policyRow,key=row.querySelector('[data-policy-key]')?.value.trim()||old;
        this._sync();const draft=clone(this._draft),current=draft.action_policy.actions[key];
        if(typeSelect.value==='template')draft.action_policy.actions[key]={type:'template',
          template:'action: domain.service\ntarget:\n  entity_id: domain.entity\ndata:\n  value: {{ response.value }}',
          allow:{actions:['domain.service'],entities:['domain.entity']}};
        else{
          const candidate=responseFields(draft.response_schema).find(f=>!['status','reason','changes'].includes(f.key)&&!Object.hasOwn(draft.action_policy.actions,f.key));
          if(!candidate)throw new Error('Define a scalar AI response field before changing to a direct entity action.');
          delete draft.action_policy.actions[key];draft.action_policy.actions[candidate.key]={type:candidate.kind,entity_id:''};
        }
        this._commit(draft);this._render();
      }catch(e){this._fail(e);}
    }));
    root.querySelector('[data-add-template]')?.addEventListener('click',()=>{try{
      this._sync();const draft=clone(this._draft);draft.action_policy??={mode:'ask',actions:{}};draft.action_policy.actions??={};
      let n=1;while(draft.action_policy.actions[`jinja_action_${n}`])n++;
      draft.action_policy.actions[`jinja_action_${n}`]={type:'template',
        template:'action: domain.service\ntarget:\n  entity_id: domain.entity\ndata:\n  value: {{ response.value }}',
        allow:{actions:['domain.service'],entities:['domain.entity']}};
      this._commit(draft);this._render();
    }catch(e){this._fail(e);}});
    root.querySelectorAll('[data-template-sample]').forEach(area=>area.addEventListener('input',()=>{
      const key=area.closest('[data-policy-row]')?.dataset.policyRow;if(key)this._templateSamples[key]=area.value;
    }));
    root.querySelectorAll('[data-template-test]').forEach(button=>button.addEventListener('click',()=>this._testExecution(button.dataset.templateTest)));
    root.getElementById('delete-agent')?.addEventListener('click',()=>this._deleteAgent());
    root.getElementById('add-prompt-dependencies')?.addEventListener('click',()=>this._includePromptDependencies());
    root.querySelectorAll('[data-include-prompt]').forEach(button=>button.addEventListener('click',()=>this._includePromptDependencies(button.dataset.includePrompt)));
    root.querySelectorAll('[data-template-preview]').forEach(button=>button.addEventListener('click',()=>this._previewTemplate(button.dataset.templatePreview)));
    root.querySelectorAll('[data-sample-value]').forEach(slider=>slider.addEventListener('input',()=>{
      const output=root.querySelector(`[data-slider-output="${slider.dataset.sampleValue}"]`);
      if(output)output.textContent=slider.value;
    }));
    root.getElementById('history-preset')?.addEventListener('change',event=>{try{
      this._sync();if(event.target.value!=='custom'){
        const draft=clone(this._draft);draft.history_window=event.target.value;this._commit(draft);this._render();
      }else root.getElementById('history-window')?.focus();
    }catch(e){this._fail(e);}});
    root.getElementById('history-set-relative')?.addEventListener('click',()=>{try{
      const expression=relativeWindow(root.getElementById('history-amount').value,root.getElementById('history-unit').value);
      this._sync();const draft=clone(this._draft);draft.history_window=expression;this._commit(draft);this._render();
    }catch(e){this._fail(e);}});
    root.querySelectorAll('[data-entity-range]').forEach(select=>select.addEventListener('change',()=>{try{
      this._sync();this._commit(setEntityRange(this._draft,select.dataset.entityRange,select.value));this._render();
    }catch(e){this._fail(e);}}));
    root.querySelectorAll('[data-policy-row]').forEach(row=>{
      const keyInput=row.querySelector('[data-policy-key]');
      keyInput?.addEventListener('change',()=>{try{
        const old=row.dataset.policyRow,next=keyInput.value;
        const previous=this._draft.action_policy?.actions?.[old]||{};
        this._sync();const draft=clone(this._draft),mapping=draft.action_policy?.actions?.[next];
        {
          const schemaField=responseFields(draft.response_schema).find(x=>x.key===next);
          if(schemaField&&schemaField.kind!==kindFromEntity(mapping?.entity_id)){
            mapping.entity_id='';mapping.type=schemaField.kind;
            for(const k of ['min','max','max_delta','min_length','max_length','pattern','allowed_values'])delete mapping[k];
          }
        }
        this._commit(draft);this._render();
      }catch(error){this._fail(error);}});
      const search=row.querySelector('[data-policy-target-search]');
      search?.addEventListener('input',()=>this._policyTargetSuggestions(row,search.value));
      search?.addEventListener('focus',()=>this._policyTargetSuggestions(row,search.value));
      search?.addEventListener('keydown',e=>{
        const choices=[...row.querySelectorAll('[data-policy-target-choice]')];
        if(e.key==='Escape'){row.querySelector('[data-policy-target-options]').hidden=true;search.setAttribute('aria-expanded','false');}
        if(e.key==='Enter'){e.preventDefault();if(choices.length)try{this._policySelectTarget(row,choices[0].dataset.policyTargetChoice);}catch(error){this._fail(error);}}
      });
      row.querySelector('[data-policy-target-options]')?.addEventListener('click',e=>{
        const choice=e.target.closest('[data-policy-target-choice]');if(choice)try{this._policySelectTarget(row,choice.dataset.policyTargetChoice);}catch(error){this._fail(error);}
      });
    });
    root.querySelectorAll('[data-entity-search]').forEach(search=>{
      const kind=search.dataset.entitySearch;
      search.addEventListener('input',()=>this._entitySuggestions(kind,search.value));
      search.addEventListener('focus',()=>this._entitySuggestions(kind,search.value));
      search.addEventListener('keydown',e=>{const options=[...root.querySelectorAll(`[data-entity-kind="${kind}"]`)];
        if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(options.length){this._entityPick=(this._entityPick+(e.key==='ArrowDown'?1:-1)+options.length)%options.length;options.forEach((node,i)=>{node.classList.toggle('selected',i===this._entityPick);node.setAttribute('aria-selected',i===this._entityPick?'true':'false');});}}
        if(e.key==='Enter'){e.preventDefault();try{this._addEntity(kind,this._entityPick>=0&&options[this._entityPick]?options[this._entityPick].dataset.entityChoice:(ENTITY_ID.test(search.value.trim())?search.value:options[0]?.dataset.entityChoice||search.value));}catch(error){this._error=error.message;this._showError();}}
        if(e.key==='Escape'){root.getElementById('entity-options-'+kind).hidden=true;search.setAttribute('aria-expanded','false');}
      });
    });
    root.querySelectorAll('[data-entity-choice]').forEach(()=>{}); // choices are inserted as queries are typed
    root.querySelectorAll('.suggestions').forEach(list=>list.addEventListener('click',e=>{const target=e.target.closest('[data-entity-choice]');if(!target)return;try{this._addEntity(target.dataset.entityKind,target.dataset.entityChoice);}catch(error){this._error=error.message;this._showError();}}));
    root.querySelectorAll('[data-entity-add]').forEach(node=>node.addEventListener('click',()=>{try{const kind=node.dataset.entityAdd,query=root.querySelector(`[data-entity-search="${kind}"]`).value;this._addEntity(kind,ENTITY_ID.test(query.trim())?query:root.querySelector(`#entity-options-${kind} [data-entity-choice]`)?.dataset.entityChoice||query);}catch(e){this._error=e.message;this._showError();}}));
    root.querySelectorAll('[data-entity-remove]').forEach(node=>node.addEventListener('click',()=>this._removeEntity(node.dataset.entityRemove,node.dataset.entityId)));
    root.getElementById('validate')?.addEventListener('click',()=>this._validate());root.getElementById('compare')?.addEventListener('click',()=>this._compare());root.getElementById('save-draft')?.addEventListener('click',()=>this._saveDraft());
    root.getElementById('load-draft')?.addEventListener('click',()=>this._loadDraft());root.getElementById('export')?.addEventListener('click',()=>this._export());root.getElementById('apply')?.addEventListener('click',()=>this._apply());root.getElementById('reload')?.addEventListener('click',()=>this._discard());
    root.getElementById('import')?.addEventListener('change',e=>this._import(e.target.files[0]));root.querySelectorAll('[data-restore]').forEach(node=>node.addEventListener('click',()=>this._restore(node.dataset.restore)));
  }
  _render(){if(!this.shadowRoot)return;
    // The revision panel is independently scrollable; don't jump back to the
    // latest version when another editor tab is opened.
    const previousRevisionScroll=this.shadowRoot.querySelector('.revision-sidebar')?.scrollTop??0;
    const previousTabScroll=this.shadowRoot.querySelector('.studio-tabs')?.scrollLeft??0;
    const previousDraftsOpen=this.shadowRoot.querySelector('.draft-options')?.open??false;
    this._toolbarObserver?.disconnect();
    const active=this._data;this._touched=false;this.shadowRoot.innerHTML=`<style>
    :host{display:block;color:var(--primary-text-color,#f2f2f2);min-width:0}*{box-sizing:border-box}
    .panel{background:var(--ha-card-background,var(--card-background-color,#1d222b));border:1px solid var(--divider-color,#3e4550);border-radius:13px;padding:20px;min-width:0}
    h2{font-size:21px;margin:0 0 5px}h3{font-size:16px;margin:20px 0 10px}.head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px}.muted,.hint,small{color:var(--secondary-text-color,#aeb5c0);font-size:12px}.hint{line-height:1.5;margin:10px 0}.agent-selector-row{display:grid;grid-template-columns:minmax(0,1fr) var(--studio-sidebar-width,310px);gap:17px;align-items:center;margin:14px 0 20px}
    .sel{width:100%;max-width:none;font:inherit;font-weight:700;border:2px solid #d4a24c;background:var(--card-background-color,#202632);color:inherit;border-radius:9px;padding:13px 14px;min-height:48px;margin:0}
    button,.file-label{min-height:41px;padding:9px 13px;font:inherit;border:1px solid #57535c;background:var(--secondary-background-color,#252b35);color:inherit;border-radius:8px;cursor:pointer;line-height:1.3}button:hover{border-color:#c8a154}button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:2px solid #dda94d;outline-offset:2px}button:disabled{opacity:.5;cursor:not-allowed}.primary{background:#89651f;color:white;border:1px solid #e3b256;font-weight:750}.primary:hover{background:#a17b2d}.danger{background:#642b31;color:#ffe8e7;border:1px solid #cb7276;font-weight:700}.danger:hover{background:#79353a;border-color:#eb9198}.secondary-action{border-color:#89714a;background:#322c27;color:#ffe2a6;font-weight:650}.secondary-action:hover{background:#433728}
    .tabs,.toolbar,.mode-toggle{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 18px}.tabs button.active,.mode-toggle button.active{background:#73541d;border-color:#e4b657;color:#fff;font-weight:700}
    .form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 20px}.form-field{display:flex;flex-direction:column;gap:7px;margin:9px 0;min-width:0;font-size:13px;font-weight:600}.form-field.check{flex-direction:row;flex-wrap:wrap;align-items:center}.form-field small{font-weight:400}
    input:not([type=checkbox]),select,textarea{width:100%;min-width:0;border:1px solid var(--divider-color,#515a65);background:var(--primary-background-color,#111820);color:inherit;border-radius:8px;padding:11px;font:inherit}input[type=checkbox]{accent-color:#daab50;width:18px;height:18px;margin:0 7px 0 0}textarea{min-height:310px;resize:vertical;font:13px/1.65 ui-monospace,Consolas,monospace}textarea.prompt{min-height:480px;font-family:inherit;font-size:15px;line-height:1.5}.inline-check{display:flex;align-items:center;gap:6px;font-size:13px;font-weight:600;margin:10px 0}
    .entity-table{width:100%;border-collapse:collapse;font-size:13px}.entity-table th,.entity-table td{padding:12px 9px;border-bottom:1px solid var(--divider-color,#555);text-align:left}.entity-table th{font-size:12px;color:var(--secondary-text-color,#b0b0b0)}.entity-table code{overflow-wrap:anywhere;font-size:12px}.entity-table select{min-width:160px}.entity-missing{display:block;color:#eab36d}.history-panel{padding:14px;margin-top:14px;border:1px solid #6b5b46;border-radius:9px}.history-inactive{opacity:.65}.slider-control{display:flex;align-items:center;gap:12px}.slider-control input[type=range]{flex:1;accent-color:#d9a74c}.slider-control output{font-weight:700;min-width:52px;text-align:right;font-variant-numeric:tabular-nums}.template-limits{min-height:105px}.template-sample{min-height:160px}.template-test{margin:15px 0}.template-preview{border:1px solid #63876c;padding:12px;margin-top:10px;border-radius:8px}.template-preview.invalid{border-color:#be6767}.template-preview pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:400px;overflow:auto;font-size:12px}
    .entity-picker{border:1px solid var(--divider-color,#46505b);border-radius:10px;padding:15px;margin:15px 0}.entity-entry{display:flex;gap:9px;position:relative}.chips{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}.chip{display:inline-flex;align-items:center;gap:4px;border-radius:19px;background:var(--secondary-background-color,#343d48);border:1px solid #70592d;padding:5px 7px 5px 12px;max-width:100%;font:12px ui-monospace,Consolas,monospace}.chip span{overflow:hidden;text-overflow:ellipsis}.chip button{padding:1px 7px;border:0;background:transparent;font-size:18px}
    .suggestions{border:1px solid #a8884c;border-radius:8px;overflow:auto;max-height:270px;margin-top:5px;box-shadow:0 5px 12px #0003}.suggestions[hidden]{display:none}.suggestions button{width:100%;display:flex;align-items:center;justify-content:space-between;text-align:left;gap:10px;border:0;border-bottom:1px solid var(--divider-color,#383f47);border-radius:0;padding:10px}.suggestions button.selected,.suggestions button:hover{background:#4c3d21}.suggestions small{font-family:ui-monospace,Consolas,monospace}
    .target-current{border:1px solid #625b65;background:rgba(255,255,255,.035);border-radius:8px;padding:10px 12px;display:flex;flex-direction:column;gap:4px;overflow-wrap:anywhere}.target-current strong{font-size:13px}.target-invalid{border-color:#d67676;background:rgba(180,50,60,.12)}.policy-inferred{margin:12px 0 5px;display:flex;flex-wrap:wrap;align-items:center;gap:10px}.policy-inferred strong{border:1px solid #85714e;border-radius:7px;background:#30291e;padding:5px 10px;color:#eed39e;font-size:12px}.policy-target .suggestions{max-height:220px}.policy-target .suggestions button{white-space:normal}.action-card code{font:12px ui-monospace,Consolas,monospace;color:#efd5a6}.policy-explanation{margin:12px 0;padding:10px 12px;border:1px solid #554c52;border-radius:8px}.policy-explanation summary{cursor:pointer;color:#ddc49b;font-weight:600}.policy-explanation .form-field{margin-top:12px}
    .schema-head{font-size:12px;color:var(--secondary-text-color);margin:10px 0}.schema-row{display:grid;grid-template-columns:1fr 135px 85px 1.3fr auto;gap:8px;align-items:center;margin:8px 0}.schema-row button{padding:8px}.readonly{white-space:pre-wrap;max-height:330px;overflow:auto}.action-card{border:1px solid #625966;background:rgba(255,255,255,.025);padding:15px;border-radius:10px;margin:14px 0;box-shadow:inset 3px 0 0 rgba(213,165,82,.24)}.action-card .head{padding-bottom:11px;border-bottom:1px solid #534b53;margin-bottom:12px}.action-card [data-policy-remove]{background:#642b31;border:1px solid #cb7276;color:#ffe8e7;font-weight:750;min-height:41px;padding:9px 15px}.action-card [data-policy-remove]:hover{background:#79353a;border-color:#eb9198}.generation-list{display:grid;gap:10px}.generation-row{display:grid;grid-template-columns:180px minmax(0,1fr);align-items:start;gap:15px;border-bottom:1px solid var(--divider-color,#353b45);padding:10px 0}
    .model-catalog,.model-parameters{border:1px solid #716555;border-radius:10px;padding:15px;margin-bottom:14px;background:var(--primary-background-color,#151921);min-width:0}
    .model-catalog-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}
    .model-catalog h4,.model-parameters h4{margin:0;font-size:15px}.model-catalog-head .hint,.model-parameters-head .hint{margin:6px 0 12px}
    .model-filters{display:grid;grid-template-columns:minmax(0,1fr) 160px;gap:12px}.selected-model{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px;margin:8px 0;border-radius:8px;background:rgba(202,158,81,.09);border:1px solid #856a3b}.selected-model span{font-size:12px;color:var(--secondary-text-color,#bfc4ce)}.selected-model strong{font-size:13px;overflow-wrap:anywhere}
    .model-table-scroll{max-width:100%;overflow:auto;border:1px solid #55535b;border-radius:9px;max-height:500px}
    .model-table{width:100%;border-collapse:collapse;font-size:12px;line-height:1.45}.model-table th{position:sticky;top:0;background:var(--secondary-background-color,#282d36);z-index:2;text-align:left;white-space:nowrap}.model-table td,.model-table th{border-bottom:1px solid var(--divider-color,#3a404b);padding:10px 9px;vertical-align:middle}.model-table td strong{display:block;font-size:12px}.model-table td small{display:block;font-family:ui-monospace,monospace;font-weight:400;overflow-wrap:anywhere}.model-table tr.selected{background:rgba(218,166,73,.13)}.model-table button.sort{border:0;padding:4px 0;background:none;font-size:12px;min-height:25px;font-weight:650}.model-table td button{min-height:32px;padding:5px 8px;white-space:nowrap}.model-table td button.selected-choice{border-color:#c9a45b;color:#ffe2ab}.model-table td button:disabled{opacity:.35}.model-table .model-incompatible{color:#e6ac69}.model-tier{display:inline-block;text-transform:capitalize;padding:3px 7px;border-radius:18px;background:#3a3b42}.model-tier.free{background:#173b2d;color:#a6e7c8}.model-tier.paid{background:#4c3520;color:#f5d1a1}.model-table .empty-models{text-align:center;color:var(--secondary-text-color)}
    .model-name{display:flex;gap:6px;align-items:center}.model-name strong{min-width:0}.model-name a{display:inline-flex;align-items:center;justify-content:center;padding:3px;color:var(--primary-color);border-radius:4px}.model-name a ha-icon{--mdc-icon-size:16px;width:16px;height:16px}.model-name a:focus-visible{outline:2px solid var(--primary-color)}
    .price-slider-fallback{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:9px 0 14px}.price-slider-fallback label{font-size:11px;color:var(--secondary-text-color)}.price-slider-fallback input[type=range]{width:100%;min-width:0;accent-color:var(--primary-color)}
    .price-filter-details{margin:14px 0;border:1px solid var(--divider-color);border-radius:10px;padding:12px;background:var(--ha-card-background,var(--card-background-color))}.price-filter-details summary{cursor:pointer;font-weight:700;font-size:13px;line-height:1.6}.price-filter-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin:14px 0}.price-filter-item{border:1px solid var(--divider-color);border-radius:9px;padding:15px;min-width:0}.price-filter-item strong,.price-filter-item small{display:block}.price-filter-item small{font-size:11px;color:var(--secondary-text-color);line-height:1.5}.price-filter-item svg{margin-top:13px}.price-filter-item ha-slider{display:block;width:100%;margin:10px 0 14px}.price-input-pair{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:8px}.price-input-pair label{font-size:12px;min-width:0}.price-input-pair input{width:100%;margin:6px 0 0}.price-actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.price-actions span{font-size:11px;color:var(--secondary-text-color)}
    @media(max-width:790px){.price-filter-grid{grid-template-columns:1fr}}
    .model-pagination{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:10px;flex-wrap:wrap}.model-pagination span{font-size:12px;color:var(--secondary-text-color)}.model-pagination>div{display:flex;gap:7px}.model-warning{padding:10px;border:1px solid #b97742;border-radius:8px;color:#ffce9c}
    .model-parameter-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}.model-parameter{min-width:0;padding:10px;border:1px solid #57505b;border-radius:8px;background:rgba(255,255,255,.035);display:flex;flex-direction:column;gap:8px}.model-parameter small{line-height:1.4}.model-parameter .inline-check{align-items:center;justify-content:flex-start;white-space:normal;margin:0;font-size:12px}.model-parameter input,.model-parameter select{width:100%}
    @media(max-width:1100px){.model-parameter-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
    @media(max-width:480px){.model-parameter-grid,.model-filters{grid-template-columns:1fr}}
    .diff-block{border:1px solid var(--divider-color,#4e5866);border-radius:9px;overflow:hidden;margin:14px 0}.diff-block header{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:11px;background:var(--secondary-background-color,#252c35)}.diff-block header strong{margin-right:auto}.add-count{color:#62d39d}.remove-count{color:#ffa2a4}.code-diff{font:12px/1.5 ui-monospace,Consolas,monospace;overflow:auto;max-height:550px;background:#151921;color:#e7e7e9}.code-line{display:flex;white-space:pre-wrap;overflow-wrap:anywhere}.code-line .sign{flex:0 0 30px;text-align:center;user-select:none;opacity:.8}.code-text{flex:1;min-width:0;padding-right:10px}.code-line.remove{background:#51252b;color:#ffd6d6}.code-line.add{background:#173b2d;color:#b4f7d0}.diff-columns{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1px;background:#515967}.diff-caption{background:#242b35;color:#cdd3de;padding:8px}.diff-columns>div{min-width:0;background:#151921}
    .rev{display:flex;justify-content:space-between;align-items:center;gap:9px;flex-wrap:wrap;border:1px solid var(--divider-color,#414a56);border-radius:9px;padding:12px;margin:9px 0}.rev small{display:block;margin-top:5px}.message{color:#85e5b3;margin:10px 0}.error{color:#ffaaa8;margin:10px 0}.drafts{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.drafts select{max-width:480px}

    .template-preview{border:1px solid #84714e;background:rgba(191,151,70,.07);border-radius:10px;padding:15px;margin-top:16px;font-size:13px;line-height:1.55}.template-preview p{margin:6px 0 13px}.template-preview p:last-child{margin-bottom:0}
    .studio-header{display:flex;align-items:flex-start;justify-content:space-between;gap:18px;flex-wrap:wrap;margin:0 0 13px;padding:3px 2px}
    .studio-header h2{font-size:22px;margin:0 0 6px;font-weight:750}.studio-header .muted{font-size:13px}
    .studio-toolbar{position:sticky;top:calc(var(--ep-nav-height,56px) + 6px);z-index:25;display:flex;align-items:center;flex-wrap:wrap;gap:9px;background:var(--ha-card-background,var(--card-background-color,#1d222b));border:1px solid #6e6259;border-radius:12px;padding:11px 13px;margin:12px 0;box-shadow:0 8px 22px #0006}
    .toolbar-save{display:flex;align-items:center;gap:9px;flex-wrap:wrap;margin-left:auto}.studio-toolbar .primary{margin-left:0}.studio-toolbar .status-pill{font-size:12px;font-weight:700;border:1px solid var(--divider-color,#414a56);padding:7px 10px;border-radius:99px}
    .studio-toolbar .status-pill.dirty{color:#e9b85c;border-color:#a88137;background:rgba(194,145,55,.1)}
    .studio-layout{display:grid;grid-template-columns:minmax(0,1fr) var(--studio-sidebar-width,310px);gap:17px;align-items:start}
    .studio-workspace,.revision-sidebar{min-width:0}
    .studio-workspace{display:grid;gap:15px}
    .studio-editor{min-width:0;position:sticky;top:calc(var(--ep-nav-height,56px) + var(--ep-toolbar-height,66px) + 13px);z-index:18;border:1px solid #706356;background:var(--ha-card-background,var(--card-background-color,#1d222b));border-radius:12px;padding:0 16px;box-shadow:0 5px 16px #0005}
    .revision-sidebar{position:sticky;top:calc(var(--ep-nav-height,56px) + var(--ep-toolbar-height,66px) + 13px);background:var(--ha-card-background,var(--card-background-color,#1d222b));border:1px solid #78664f;border-radius:12px;padding:16px;max-height:calc(100vh - var(--ep-nav-height,56px) - var(--ep-toolbar-height,66px) - 28px);overflow:auto;box-shadow:0 5px 16px #0004}
    .revision-sidebar h3{margin:0 0 8px;font-size:17px}.revision-sidebar .hint{margin:6px 0 12px}
    .revision-list{display:grid;gap:8px}.revision-item{padding:11px;border:1px solid var(--divider-color,#434955);border-radius:9px;background:var(--secondary-background-color,#252a34)}
    .revision-item.active{border-color:#ba914c;background:rgba(178,134,59,.1)}.revision-item strong{font-size:14px}.revision-item p{font-size:13px;line-height:1.45;overflow-wrap:anywhere;margin:6px 0}
    .revision-item small{display:block;margin:4px 0 10px;font-size:11px}.revision-item button{width:100%;font-size:12px}.revision-flag{display:inline-block;border-radius:99px;font-size:10px;font-weight:750;color:#f9d38a;margin-left:6px}
    .form-section{min-width:0;margin:0 0 15px;border:1px solid #69606b;border-radius:12px;background:var(--ha-card-background,var(--card-background-color,#1d222b));overflow:hidden;box-shadow:0 4px 14px #0003}
    ${HELP_CSS}
    .section-heading,.ep-help-row{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.ep-help-row h4,.ep-help-row h3{margin:0}
    .form-section:last-child{margin-bottom:0}.section-heading{padding:15px 17px 13px;border-bottom:1px solid #66606c;background:var(--secondary-background-color,#242a34);box-shadow:inset 3px 0 0 #c49a55}
    .section-heading h3{font-size:16px;font-weight:750;margin:0}.section-heading .hint{margin:5px 0 0}.section-body{padding:17px;min-width:0}
    .studio-tabs{display:flex;flex-wrap:nowrap;gap:4px;margin:0;border:0;padding:4px 0 0;overflow-x:auto;overflow-y:hidden;scrollbar-width:thin}
    .studio-tabs button{flex:0 0 auto;white-space:nowrap;border:0;border-bottom:3px solid transparent;border-radius:0;min-height:48px;padding:12px 11px 11px;background:transparent;color:var(--secondary-text-color,#c4bfbd);font-size:13px;font-weight:550}
    .studio-tabs button.active{background:rgba(218,170,87,.06);border-bottom:3px solid #e3b052;color:#f1c77f;font-weight:750}.studio-tabs button:hover{background:rgba(218,170,87,.09)}.studio-tabs button:focus-visible{outline-offset:-3px}
    .draft-options{border:1px solid #635a63;border-radius:10px;background:var(--ha-card-background,var(--card-background-color,#1d222b));padding:12px 15px}
    .draft-options summary{cursor:pointer;font-weight:650;font-size:13px}.draft-options .hint{margin:9px 0}
    .draft-options .toolbar{margin:8px 0}.studio-feedback{min-height:0;margin:2px 0 4px}
    .editor-content{min-width:0}.editor-content .entity-picker{background:var(--primary-background-color,#161b25);border-color:#625967}.studio-toolbar .status-pill{white-space:nowrap}
    @media(max-width:1050px){:host{--studio-sidebar-width:250px}.revision-sidebar{padding:12px}}
    @media(max-width:800px){.studio-layout,.agent-selector-row{grid-template-columns:1fr}.revision-sidebar{position:static;max-height:none}.studio-editor{padding:0 12px}.toolbar-save{margin-left:0}.studio-toolbar{gap:7px}}
    @media(max-width:480px){.studio-toolbar{padding:9px}.studio-toolbar button{font-size:12px;padding:9px 10px}.studio-tabs button{padding:12px 10px}.toolbar-save{width:100%}.toolbar-save button{flex:1}}
    @media(max-width:760px){.panel{padding:12px}.form-grid,.diff-columns{grid-template-columns:1fr}.schema-row{grid-template-columns:1fr 1fr}.schema-row [data-schema-description]{grid-column:span 2}.generation-row{grid-template-columns:1fr}.entity-entry{flex-wrap:wrap}}
    /* Shared Home Assistant theme variables (including Default/light mode). */
    :host {color:var(--primary-text-color);}
    .studio-toolbar,.studio-editor,.revision-sidebar,.form-section,.draft-options,.model-catalog,.model-parameters,.action-card,.history-panel,.entity-picker,.template-preview,.policy-explanation,.policy-details,.selected-model {background:var(--ha-card-background,var(--card-background-color));border-color:var(--divider-color);box-shadow:none;}
    .section-heading,.diff-block header,.model-table th {background:var(--secondary-background-color,var(--card-background-color));border-color:var(--divider-color);box-shadow:none;}
    .studio-tabs button.active {color:var(--primary-color);border-bottom-color:var(--primary-color);background:var(--secondary-background-color,var(--card-background-color));}
    .studio-tabs button:hover {background:var(--secondary-background-color,var(--card-background-color));}
    .revision-item.active,.model-table tr.selected,.selected-model {background:var(--secondary-background-color,var(--card-background-color));border-color:var(--divider-color);}
    .model-table td button.selected-choice {color:var(--primary-color);border-color:var(--primary-color);}
    .model-parameter,.target-current,.model-table-scroll,.suggestions,.chip {background:var(--secondary-background-color,var(--card-background-color));border-color:var(--divider-color);}
    .suggestions button.selected,.suggestions button:hover {background:var(--secondary-background-color,var(--card-background-color));}
    .action-card,.section-heading {box-shadow:none;}
    .model-catalog a,.editor-content a {color:var(--primary-color);}
    .slider-control input[type=range] {accent-color:var(--primary-color);}
    .policy-inferred strong,.revision-flag {color:var(--primary-text-color);background:var(--secondary-background-color,var(--card-background-color));border-color:var(--divider-color);}
    .model-tier,.model-tier.free,.model-tier.paid {background:var(--secondary-background-color,var(--card-background-color));color:var(--primary-text-color);}
    .message {color:var(--primary-text-color);}.error {color:var(--error-color);}
    .status-pill.sync {color:#064E3B;border:1px solid #34D399;background:#D1FAE5;}
    .studio-toolbar .status-pill.dirty {color:#991B1B;border:1px solid #F87171;background:#FEE2E2;}
    .studio-toolbar{display:block;}
    .studio-toolbar-buttons .status-pill{display:inline-flex;align-items:center;}
        .studio-toolbar-buttons{display:flex;align-items:center;flex-wrap:wrap;gap:9px;}
    .studio-toolbar-feedback{display:flex;flex-wrap:wrap;gap:8px 22px;margin-top:11px;padding-top:10px;border-top:1px solid var(--divider-color);min-width:0;}
    .studio-toolbar-feedback .feedback-entry{display:flex;align-items:baseline;gap:8px;min-width:0;overflow-wrap:anywhere;font-size:13px;line-height:1.5;}
    .studio-toolbar-feedback .feedback-entry:empty{display:none;}
    .studio-toolbar-feedback .feedback-entry:not(:has(.feedback-text:not(:empty))){display:none;}
    .studio-toolbar-feedback .feedback-label{font-weight:700;color:var(--secondary-text-color);white-space:nowrap;}
    .studio-toolbar-feedback .validation-feedback{color:var(--success-color,#2e7d32);}
    .studio-toolbar-feedback .save-feedback{color:var(--primary-text-color);}
    .studio-toolbar-feedback .save-feedback.error{color:var(--error-color,#c62828);}
    .policy-effect {display:flex;gap:12px;align-items:flex-start;border:1px solid var(--info-color,var(--primary-color));border-left:4px solid var(--info-color,var(--primary-color));border-radius:9px;padding:14px;background:color-mix(in srgb,var(--info-color,var(--primary-color)) 10%,var(--card-background-color));margin:12px 0 16px;}
    .policy-effect-symbol{font-size:22px;line-height:1;color:var(--info-color,var(--primary-color));}
    .policy-effect strong{font-size:14px;}.policy-effect .hint{margin:6px 0;color:var(--secondary-text-color);}.policy-effect p:last-child{margin:8px 0 0;font-weight:650;}
    .deadline-control{margin:14px 0;padding:10px 14px;border:1px solid var(--divider-color);border-radius:9px;}
    .deadline-control>strong{font-size:13px;}.deadline-control .hint{margin:5px 0;}.deadline-control>small{display:block;margin:3px 0 5px;}
    .deadline-grid{display:grid;grid-template-columns:repeat(3,minmax(75px,150px));gap:12px;}
    @media(max-width:480px){.deadline-grid{grid-template-columns:repeat(3,minmax(0,1fr));}}
    .schema-lane {margin:16px 0 11px;padding:9px 12px;display:flex;align-items:center;justify-content:space-between;gap:10px;border-top:2px solid var(--divider-color);border-bottom:1px solid var(--divider-color);background:var(--secondary-background-color,var(--card-background-color));}
    .schema-lane small,.schema-locked {color:var(--secondary-text-color);font-size:12px;}
    .schema-row .system-name {font-size:13px;}
    .schema-row.system-row {background:var(--secondary-background-color,var(--card-background-color));padding:8px;border-radius:7px;}
    .schema-row {grid-template-columns:minmax(115px,1fr) minmax(90px,125px) minmax(100px,160px) minmax(130px,1.3fr) 28px;}
    .policy-details {border:1px solid var(--divider-color);border-radius:9px;padding:12px;margin-top:12px;}
    .policy-details summary {color:var(--primary-text-color);cursor:pointer;font-weight:650;}
    .policy-details .form-field {margin-top:12px;}
    @media(max-width:760px){.schema-row {grid-template-columns:repeat(2,minmax(0,1fr));}.schema-row [data-schema-description]{grid-column:span 2;}.schema-lane{flex-wrap:wrap;}}
    /* Semantic status chips retain their established colors in v3. */
    button:not(.danger),.file-label,.secondary-action {background:var(--secondary-background-color,var(--card-background-color));color:var(--primary-text-color);border-color:var(--divider-color);}
    button.primary {background:var(--primary-color);border-color:var(--primary-color);color:var(--text-primary-color,var(--primary-background-color));}
    button:hover:not(:disabled):not(.danger){border-color:var(--primary-color);background:var(--secondary-background-color,var(--card-background-color));}
    button.primary:hover:not(:disabled){background:var(--primary-color);color:var(--text-primary-color,var(--primary-background-color));}
    button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline-color:var(--primary-color);}
    input[type=checkbox],.slider-control input[type=range]{accent-color:var(--primary-color);}
    .sel,.model-table-scroll,.model-parameter,.form-section,.action-card,.history-panel,.revision-sidebar,.studio-editor,.studio-toolbar,.selected-model,.model-warning,.target-current,.suggestions,.chip,.policy-inferred strong,.section-heading,.action-card .head,.policy-details{border-color:var(--divider-color);}
    .studio-tabs button.active {color:var(--primary-color);background:var(--secondary-background-color,var(--card-background-color));border-bottom-color:var(--primary-color);}
    .tabs button.active,.mode-toggle button.active {color:var(--primary-color);border-color:var(--primary-color);background:var(--secondary-background-color,var(--card-background-color));}
    .revision-item.active,.model-table tr.selected,.selected-model {border-color:var(--primary-color);background:var(--secondary-background-color,var(--card-background-color));}
    .model-warning,.entity-missing {color:var(--warning-color);border-color:var(--warning-color);}
    .action-card code,.policy-explanation summary,.revision-flag {color:var(--primary-text-color);}
    .policy-inferred strong,.model-tier,.model-table td button.selected-choice {border-color:var(--divider-color);color:var(--primary-text-color);}
    .policy-effect {border-color:var(--info-color,var(--primary-color));}
    .template-execute{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:10px 0;}
    .template-execute small{flex:1;}
    /* Neutral components follow the active Home Assistant theme. Semantic
       status chips (OK/Error/Pending/Unsaved/etc.) remain unchanged. */
    .sel,.studio-toolbar,.studio-editor,.revision-sidebar,.form-section,.draft-options,.model-catalog,
    .model-parameters,.action-card,.entity-picker,.history-panel,.selected-model,.template-preview,
    .policy-details,.policy-inferred strong,.model-parameter,.target-current,.model-table-scroll,
    .suggestions,.chip,.rev,.diff-block,.deadline-control,.schema-lane,.schema-row.system-row,
    .revision-item,.selected-model,.model-table td,.model-table th,.model-pagination,
    .toolbar-save,.section-heading {border-color:var(--divider-color);}
    .template-preview,.code-diff,.diff-columns>div,.diff-caption,.action-card,.model-parameter,
    .target-current,.entity-picker,.policy-details {background:var(--ha-card-background,var(--card-background-color));color:var(--primary-text-color);}
    .diff-columns {background:var(--divider-color);}
    .diff-caption,.model-tier,.revision-flag,.model-table th,.schema-row.system-row,
    .schema-lane,.selected-model,.history-panel,.revision-item.active {background:var(--secondary-background-color,var(--card-background-color));color:var(--primary-text-color);}
    .model-table .model-incompatible,.entity-missing {color:var(--warning-color);}
    .suggestions button.selected,.suggestions button:hover,.model-table tr.selected {
      background:var(--secondary-background-color,var(--card-background-color));}
    .action-card,.section-heading {box-shadow:none;}
    .policy-inferred strong {background:var(--secondary-background-color,var(--card-background-color));}
    .code-line.same {color:var(--primary-text-color);}
    .code-line.add {background:color-mix(in srgb,var(--success-color) 13%,var(--card-background-color));color:var(--primary-text-color);}
    .code-line.remove {background:color-mix(in srgb,var(--error-color) 13%,var(--card-background-color));color:var(--primary-text-color);}
    .general-delete{margin-top:22px;padding-top:16px;border-top:1px solid var(--divider-color);}
    .danger{background:color-mix(in srgb,var(--error-color) 13%,var(--card-background-color));color:var(--error-color);border-color:var(--error-color);}
    .danger:hover{background:color-mix(in srgb,var(--error-color) 20%,var(--card-background-color));}
    /* v3.0.1: search action belongs to its filters; selected model uses the
       same Home Assistant primary color as selected controls and actions. */
    .model-filters{grid-template-columns:minmax(0,1fr) minmax(130px,160px) auto;align-items:end;}
    .model-filters #refresh-models{min-width:104px;white-space:nowrap;min-height:43px;}
    .model-table tr.selected{background:color-mix(in srgb,var(--primary-color) 12%,var(--card-background-color));}
    .model-table td button.selected-choice,
    .model-table td button.selected-choice:hover:not(:disabled){
      background:var(--primary-color);color:var(--text-primary-color,var(--primary-background-color));
      border-color:var(--primary-color);font-weight:700;
    }
    @media(max-width:600px){.model-filters{grid-template-columns:minmax(0,1fr) minmax(0,1fr);}.model-filters .form-field:first-child{grid-column:1 / -1;}.model-filters #refresh-models{justify-self:end;}}
    @media(max-width:420px){.model-filters{grid-template-columns:1fr;}.model-filters .form-field:first-child{grid-column:auto;}.model-filters #refresh-models{justify-self:stretch;}}
    .ep-native-code{display:block;width:100%;min-height:220px;--code-mirror-height:260px;--code-mirror-max-height:600px;max-width:100%;border:1px solid var(--divider-color);border-radius:var(--ha-card-border-radius,8px);overflow:hidden}
    textarea[data-editor-size="complete"]{min-height:640px}
    .ep-native-code[data-editor-size="prompt"]{min-height:480px;--code-mirror-height:480px;--code-mirror-max-height:900px}
    .ep-native-code[data-editor-size="complete"]{min-height:640px;--code-mirror-height:640px;--code-mirror-max-height:1100px}
    /* HTML hidden must beat all display rules, including native enhancement.
       Otherwise source mirrors and icon-only buttons reappear in the UI. */
    [hidden]{display:none!important}
    /* Native selectors are deliberately not mounted inside this dense table:
       ordinary theme-aware fields keep every column on one compact row. */
    .schema-row{grid-template-columns:minmax(110px,1fr) minmax(95px,135px) minmax(110px,170px) minmax(180px,1.35fr) 32px;
      grid-template-areas:"name type required description remove";align-items:center;
      min-width:0;gap:10px;margin:7px 0;}
    .schema-row.system-row {padding:8px 10px;}
    .schema-row .schema-cell {min-height:38px;}
    .schema-row .schema-cell-description {min-width:0;}
    .schema-row .schema-cell-remove .schema-locked {font-size:14px;}

    .schema-cell{min-width:0;display:flex;align-items:center;width:100%;}
    .schema-cell-name{grid-area:name}.schema-cell-type{grid-area:type}
    .schema-cell-required{grid-area:required}.schema-cell-description{grid-area:description}
    .schema-cell-remove{grid-area:remove;justify-content:center}
    .schema-row .schema-cell .ep-native-control{width:100%;min-width:0;max-width:100%;}
    .schema-row .schema-cell input:not([type=checkbox]):not([type=hidden]),
    .schema-row .schema-cell select{width:100%;min-width:0;height:38px;min-height:38px;
      max-height:38px;padding:6px 9px;font-size:13px;}
    .schema-row .schema-cell .inline-check{margin:0;}
    @media(max-width:760px){
      .schema-row{grid-template-columns:minmax(0,1fr) minmax(0,1fr);
        grid-template-areas:"name type" "required remove" "description description";gap:10px;}
      .schema-cell-description{grid-column:auto;}
      .schema-cell-remove{justify-content:flex-end;}
    }
    .ep-native-control,.ep-native-entity-selector{display:block;width:100%;min-width:0}
    .form-field > input:not([type=checkbox]):not([type=range]),
    .form-field > select {height:40px;min-height:40px;max-height:40px;}
    .schema-row .inline-check {gap:5px;white-space:nowrap;}

    .ep-native-entity-host{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:center;margin-bottom:12px}
    .ep-native-button{min-width:0}
    .ep-dependency-summary{margin:14px 0;padding:14px;border:1px solid var(--divider-color);border-radius:10px;background:var(--secondary-background-color,var(--card-background-color))}
    .ep-dependency-warning{color:var(--warning-color,var(--primary-text-color));line-height:1.5}
    .ep-origin{font-weight:600;color:var(--primary-color)}
    @media(max-width:680px){.ep-native-entity-host{grid-template-columns:1fr}}
    </style><div class="studio-header"><div><h2>Configuration Studio</h2><div class="muted">Manage agent settings, review changes and restore earlier configurations.</div></div><span class="muted">${active?.active_revision?`Active Revision v${active.active_revision.revision_no}`:'No Active Revision'}</span></div>
    <div class="agent-selector-row"><select class="sel" aria-label="Agent to Configure" id="agent" ${this._creating?'disabled':''}>${this._creating?'<option selected>New Agent · Unsaved Configuration</option>':`<option value="">${this._agents.length?'Select agent':'No agents available'}</option>`}${this._creating?'':this._agents.map(a=>`<option value="${escapeHTML(a.agent_id)}" ${this._agentId===a.agent_id?'selected':''}>${escapeHTML(a.name)}</option>`).join('')}</select><button id="new-agent" class="secondary-action" type="button">${this._creating?'Cancel Creation':'+ Create Agent'}</button></div>
    ${active?`<div class="studio-toolbar" aria-label="Configuration Actions">
      <div class="studio-toolbar-buttons" role="toolbar" aria-label="Configuration Actions">
        <span class="status-pill ${this._dirty||this._creating?'dirty':'sync'}">${this._dirty?'● Unsaved Changes':this._creating?'New · Not Created':'✓ In Sync'}</span>
        <button type="button" id="validate" ${this._busy?'disabled':''}>✓ Validate</button>
        <button type="button" id="compare" ${this._busy?'disabled':''}>⇄ Review Changes</button>
        <button type="button" class="danger" id="reload" ${this._busy?'disabled':''}>${this._creating?'↶ Reset Template':'↶ Discard Edits'}</button>
        <div class="toolbar-save"><button type="button" class="secondary-action" id="save-draft" ${this._busy||this._creating?'disabled':''}>Save for Later</button>
        <button type="button" class="primary" id="apply" ${this._busy?'disabled':''}>${this._creating?'Create Agent':this._restoreId?'Restore This Revision':'Save &amp; Activate'}</button></div>
      </div>
      <div class="studio-toolbar-feedback" aria-live="polite">
        <div class="feedback-entry"><span class="feedback-label">Validation:</span><span id="validation-feedback" class="feedback-text validation-feedback" role="status">${escapeHTML(this._validationMessage||'')}</span></div>
        <div class="feedback-entry"><span class="feedback-label">Save / Status:</span><span id="status-message" class="feedback-text save-feedback ${this._error?'error':'message'}" role="status">${escapeHTML(this._error||this._message||'')}</span></div>
      </div>
    </div>
    <div class="studio-layout">
      <div class="studio-workspace">
        <div class="studio-editor"><div class="studio-tabs" role="tablist" aria-label="Configuration sections">${TABS.map(([id,label])=>`<button type="button" role="tab" data-tab="${id}" class="${this._tab===id?'active':''}" aria-selected="${this._tab===id}" tabindex="${this._tab===id?0:-1}" aria-controls="studio-editor-content">${label}</button>`).join('')}</div></div>
        <div class="editor-content" id="studio-editor-content" role="tabpanel">${this._renderEditor()}</div>
      </div>
      <aside class="revision-sidebar" aria-label="Configuration revision history"><div class="head"><h3>Version History</h3><span class="muted">${this._revisions.length} revisions</span></div>
        <p class="hint">${this._creating?'The first revision is created when this agent is saved.':'Select an earlier version to preview differences. Restoring creates a new revision and preserves your history.'}</p>
        ${this._drafts.length?`<div class="draft-options"><h4>Saved Working Drafts</h4><select id="draft-list" aria-label="Saved drafts">${this._drafts.map(d=>`<option value="${escapeHTML(d.draft_id)}">${escapeHTML(utcDate(d.updated_at))}</option>`).join('')}</select><button id="load-draft" type="button">Load Saved Draft</button></div>`:''}
        <div class="revision-list">${this._revisions.map(r=>`<div class="revision-item ${r.revision_id===active.active_revision?.revision_id?'active':''}"><div><strong>Version ${r.revision_no}</strong>${r.revision_id===active.active_revision?.revision_id?'<span class="revision-flag">CURRENT</span>':''}</div><p>${escapeHTML(r.change_message||'Configuration update')}</p><small>${escapeHTML(utcDate(r.created_at))}<br>${escapeHTML(r.source||'Unknown source')}</small>${r.revision_id!==active.active_revision?.revision_id?`<button type="button" data-restore="${escapeHTML(r.revision_id)}">Preview &amp; Compare</button>`:''}</div>`).join('')||'<p class="muted">No revisions yet.</p>'}</div>
      </aside>
    </div>`:''}`;
    const credential=this.shadowRoot.getElementById('openrouter-token');if(credential)credential.value=this._pendingToken||'';
    this._attach();
    const enhanceNative = () => {
      enhanceCodeEditors(this.shadowRoot,this._hass);
      enhanceFormControls(this.shadowRoot,this._hass);
      mountMultipleEntitySelector(this.shadowRoot,this._hass,ids=>{
        try{
          this._sync();let configuration=this._draft;
          for(const id of ids)configuration=setEntityRange(configuration,id,'latest_state');
          this._commit(configuration);this._render();
        }catch(error){this._fail(error);}
      });
      mountTargetSelectors(this.shadowRoot,this._hass,(row,id)=>{
        try{this._policySelectTarget(row,id);}catch(error){this._fail(error);}
      });
      enhanceButtons(this.shadowRoot,{selector:'.studio-toolbar-buttons button, .general-delete button, .toolbar button, .template-test button, .template-preview button, .policy-details button, .action-card button[data-policy-remove], .revision-sidebar button, .ep-dependency-summary button'});
    };
    enhanceNative();
    scheduleNativeEnhancement(this.shadowRoot,enhanceNative);
    const revisions=this.shadowRoot.querySelector('.revision-sidebar');if(revisions)revisions.scrollTop=previousRevisionScroll;
    const tabs=this.shadowRoot.querySelector('.studio-tabs');if(tabs)tabs.scrollLeft=previousTabScroll;
    const toolbar=this.shadowRoot.querySelector('.studio-toolbar');
    if(toolbar){const measure=()=>this.style.setProperty('--ep-toolbar-height',Math.ceil(toolbar.getBoundingClientRect().height)+'px');measure();
      if(typeof ResizeObserver!=='undefined'){this._toolbarObserver=new ResizeObserver(measure);this._toolbarObserver.observe(toolbar);}}
    this.shadowRoot.querySelector('.studio-tabs')?.addEventListener('keydown',event=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
      const tabs=[...this.shadowRoot.querySelectorAll('.studio-tabs [role="tab"]')];const current=tabs.indexOf(this.shadowRoot.activeElement);if(current<0)return;
      event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(current+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
      this._openTab(tabs[next].dataset.tab);this.shadowRoot.querySelector(`[data-tab="${tabs[next].dataset.tab}"]`)?.focus();
    });
  }
}
if (!customElements.get('entitypilot-configuration-studio')) customElements.define('entitypilot-configuration-studio', EntityPilotConfigurationStudio);
