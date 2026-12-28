import {installRefCompletion} from './ref-completion.js?v=3.3.15';
/* EntityPilot v3.3.8 HA native-control adapter.
 * No imports from private HA frontend paths. Capability-detect registered
 * components and retain working HTML fallbacks when HA has not loaded them.
 * The original controls remain canonical: every native change is mirrored to
 * their value and native change/input events, preserving existing validation.
 */
/** Native controls are selected by capability, not by guessing a minimum Core version.
 * Version-specific exclusions must be added only for confirmed HA frontend bugs.
 * This centralized policy keeps all screens on the same choice of component.
 */
export const nativeAvailable = name => typeof customElements !== 'undefined' && Boolean(customElements.get(name));

function eventValue(event, fallback) {
  return event?.detail && Object.prototype.hasOwnProperty.call(event.detail, 'value')
    ? event.detail.value : fallback;
}

export function enhanceCodeEditors(root, hass) {
  if (!nativeAvailable('ha-code-editor')) return 0;
  let count = 0;
  root.querySelectorAll('textarea[data-native-code]:not([data-native-mounted])').forEach(source => {
    const editor = document.createElement('ha-code-editor');
    editor.mode = source.dataset.nativeCode || 'yaml';
    editor.hass = hass;
    editor.value = source.value;
    editor.linewrap = true;
    editor.autocompleteEntities = editor.mode === 'jinja2' || editor.mode === 'yaml';
    if (source.dataset.entitypilotRef === 'true' && editor.mode === 'jinja2') {
      // Install before connecting: HA captures its native completion method
      // while constructing CodeMirror. Unknown expressions remain native.
      installRefCompletion(editor, hass);
    }
    editor.setAttribute('aria-label', source.getAttribute('aria-label') || 'Code Editor');
    editor.classList.add('ep-native-code');
    // Preserve distinct authoring workspaces in HA's native editor and HTML fallback.
    if (source.dataset.editorSize) editor.dataset.editorSize = source.dataset.editorSize;
    const sync = e => {
      const value = eventValue(e, editor.value);
      if (typeof value !== 'string' || source.value === value) return;
      source.value = value;
      source.dispatchEvent(new Event('input', {bubbles:true}));
    };
    editor.addEventListener('value-changed', sync);
    editor.addEventListener('input', sync);
    source.before(editor);
    source.hidden = true;
    source.dataset.nativeMounted = 'true';
    count++;
  });
  return count;
}

/**
 * Shared compact form layout for Studio, Console, History and Evaluation.
 * Use public HA input appearance and CSS parts; never reach into native shadow
 * roots or pin an unknown selector's height (which could clip its menu).
 * Hidden mirror controls must remain invisible even if a legacy section's
 * class sets display:flex. Textareas and code editors keep their own heights.
 */
export function ensureNativeFormStyles(root) {
  if (!root || root.querySelector('#ep-native-form-styles')) return;
  const style = document.createElement('style');
  style.id = 'ep-native-form-styles';
  style.textContent = `
    [hidden] { display:none !important; }
    .ep-native-control, .ep-native-entity-selector {
      box-sizing:border-box; display:block; width:100%; max-width:100%;
      min-width:0; padding:0; margin:0; align-self:center;
    }
    /* A label-free outlined ha-input is 32px in the 2026 HA design system.
       Do not force an internal Web Awesome part to 42px: it is not a stable
       cross-release height API and may create a second, oversized field. */
    ha-input.ep-native-control {
      --ha-input-padding-top:0px;
      --ha-input-padding-bottom:0px;
    }
    ha-input-search.ep-native-control { min-width:0; }
    ha-checkbox.ep-native-control { width:auto; max-width:none; display:inline-flex; flex:none; }
    ha-selector.ep-native-control { --ha-input-padding-top:0px; --ha-input-padding-bottom:0px; }
    /* Fallback fields stay compact; do not impose heights on actual native
       controls, code editors or search popovers. */
    input:not([type=checkbox]):not([type=range]):not([type=hidden]):not([type=file]),
    select { box-sizing:border-box; height:40px; min-height:40px; max-height:40px;
      padding-top:7px; padding-bottom:7px; }
    .schema-row .schema-cell input:not([type=checkbox]):not([type=hidden]),
    .schema-row .schema-cell select { height:38px; min-height:38px; max-height:38px;
      padding-top:6px; padding-bottom:6px; }
    .ep-native-code, textarea { height:auto; max-height:none; }
    .schema-cell, .form-field, .generation-row, .model-filters > *,
    .entity-entry > *, .policy-target { min-width:0; }
    .ep-native-control[hidden], .ep-native-button[hidden] { display:none !important; }
    /* The editor and multiline Jinja/JSON fields deliberately retain their
       authoring heights; the compact rules above only affect scalar fields. */
  `;
  root.append(style);
}

/** Reuse Home Assistant form controls without replacing the existing form engine. */
export function enhanceFormControls(root, hass) {
  ensureNativeFormStyles(root);
  let count = 0;
  // Use the original form elements as the canonical value/event surface.
  // The selector includes nested Schema/Action controls, which are not wrapped
  // in <label> and were previously missed by native-control enhancement.
  root.querySelectorAll('input:not([type=hidden]):not([type=file]), select').forEach(source => {
    if (source.dataset.nativeMounted || source.dataset.nativeSkip || source.hidden || source.hasAttribute('hidden') ||
        source.closest('[data-native-disabled], .schema-row, .entity-table, .model-table') ||
        source.closest('[data-native-entity-selector]') ||
        source.hasAttribute('data-entity-search') ||
        source.hasAttribute('data-policy-target-search') ||
        source.closest('.suggestions')) return;
    let element;
    if (source.matches('input[type="checkbox"]') && nativeAvailable('ha-checkbox')) {
      element = document.createElement('ha-checkbox');
      element.checked = source.checked;
    } else if (source.matches('select') && nativeAvailable('ha-selector')) {
      element = document.createElement('ha-selector');
      element.hass = hass;
      // HA defaults short option lists to radio buttons unless dropdown is explicit.
      element.selector = {select: {mode:'dropdown',options:[...source.options].map(opt=>({value:opt.value,label:opt.textContent}))}};
      element.value = source.value;
    } else if (source.matches('input[type="range"]') && nativeAvailable('ha-selector')) {
      element = document.createElement('ha-selector');
      element.hass = hass;
      element.selector = {number: {min:Number(source.min||0),max:Number(source.max||100),
        step:Number(source.step||1),mode:'slider'}};
      element.value = Number(source.value);
    } else if (source.matches('input[type="search"]') && nativeAvailable('ha-input-search')) {
      element = document.createElement('ha-input-search');
      element.value = source.value;
      element.placeholder = source.placeholder || '';
    } else if (source.matches('input') && nativeAvailable('ha-input')) {
      element = document.createElement('ha-input');
      // Public HA 2026.x appearance. Compact, non-floating label is already
      // outside the control in EntityPilot's own field layout.
      element.appearance = 'outlined';
      element.type = ['number','password','search','email'].includes(source.type) ? source.type : 'text';
      element.value = source.value;
      element.placeholder = source.placeholder || '';
      if (source.min !== '') element.min = source.min;
      if (source.max !== '') element.max = source.max;
      if (source.step !== '') element.step = source.step;
    } else return;
    element.classList.add('ep-native-control');
    element.disabled = source.disabled;
    element.setAttribute('aria-label', source.getAttribute('aria-label') || source.closest('label')?.querySelector('span')?.textContent || source.id?.replace(/[-_]/g,' ') || 'Input');
    const sync = e => {
      const value = eventValue(e, source.type === 'checkbox' ? element.checked : element.value);
      const normalized = source.type === 'checkbox' ? Boolean(value) : String(value ?? '');
      if (source.type === 'checkbox') {
        if (source.checked === normalized) return;
        source.checked = normalized;
      } else {
        if (source.value === normalized) return;
        source.value = normalized;
      }
      source.dispatchEvent(new Event('input',{bubbles:true}));
      source.dispatchEvent(new Event('change',{bubbles:true}));
    };
    element.addEventListener('value-changed', sync);
    element.addEventListener('change', sync);
    element.addEventListener('input', sync);
    source.before(element);
    source.hidden = true;
    source.dataset.nativeMounted = 'true';
    /* Some HA releases register ha-input/ha-selector but render them at 56px
       (or larger) in compact, label-free form layouts. Merely detecting the
       tag is insufficient. Detect the *rendered* height and restore the real
       source control when the native implementation cannot fit the form.
       Preserve its original listeners, value and accessibility in that case.
       Two RAFs allow asynchronous Lit rendering to settle. */
    if (source.type !== 'checkbox' &&
        (element.localName === 'ha-input' || element.localName === 'ha-selector' ||
         element.localName === 'ha-input-search') && typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!element.isConnected || !source.isConnected || !source.dataset.nativeMounted) return;
        const renderedHeight = element.getBoundingClientRect().height;
        if (renderedHeight > 49) {
          // Save the native value before removing it, including typed edits.
          const value = element.value;
          const changed = value !== undefined && value !== null && String(value) !== source.value;
          if (changed) source.value = String(value);
          element.remove();
          source.hidden = false;
          source.removeAttribute('data-native-mounted');
          source.dataset.nativeSkip = 'oversized';
          // Unmounting alone must not make an untouched draft "Unsaved".
          if (changed) source.dispatchEvent(new Event('input', {bubbles:true}));
        }
      }));
    }
    count++;
  });
  return count;
}

/** Native multi-entity picker for adding *draft* inputs only; no auto-share. */
export function mountMultipleEntitySelector(root, hass, onAdd) {
  if (!nativeAvailable('ha-selector') || !hass || !root.querySelector('[data-native-entity-selector]')) return false;
  const host = root.querySelector('[data-native-entity-selector]');
  if (host.dataset.nativeMounted) return true;
  const selector = document.createElement('ha-selector');
  selector.hass = hass;
  selector.selector = {entity: {multiple:true}};
  selector.value = [];
  selector.classList.add('ep-native-entity-selector');
  let pending = [];
  selector.addEventListener('value-changed',event => {
    const value = eventValue(event, selector.value);
    pending = (Array.isArray(value) ? value : value ? [value] : []).filter(id => typeof id === 'string');
  });
  const button = document.createElement('ha-button');
  const nativeButton = nativeAvailable('ha-button');
  const add = nativeButton ? button : document.createElement('button');
  if (nativeButton) {add.variant='brand'; add.appearance='filled';}
  add.textContent = 'Add Selected Entities';
  add.addEventListener('click',()=>{if(pending.length)onAdd([...new Set(pending)]);});
  host.append(selector,add);
  host.dataset.nativeMounted = 'true';
  const legacy = host.parentElement?.querySelector('.entity-entry');
  if (legacy)legacy.hidden = true;
  const suggestions = host.parentElement?.querySelector('.suggestions');
  if(suggestions)suggestions.hidden=true;
  return true;
}

export function mountTargetSelectors(root, hass, onSelect) {
  if (!nativeAvailable('ha-selector') || !hass) return 0;
  let count=0;
  root.querySelectorAll('[data-policy-row] .policy-target:not([data-native-mounted])').forEach(host=>{
    const row=host.closest('[data-policy-row]');
    const target=host.querySelector('[data-policy-attr="entity_id"]');
    if (!row||!target) return;
    const picker=document.createElement('ha-selector');
    const field=row.querySelector('[data-policy-key]')?.value;
    // Domain constraints stay enforced by the existing EntityPilot callback.
    picker.hass=hass;
    picker.selector={entity:{}};
    picker.value=target.value||'';
    picker.setAttribute('aria-label',`Target Entity for ${field||'action'}`);
    picker.classList.add('ep-native-entity-selector');
    picker.addEventListener('value-changed',e=>{
      const value=eventValue(e,picker.value);
      if (typeof value==='string' && value && value!==target.value) onSelect(row,value);
    });
    const search=host.querySelector('[data-policy-target-search]');
    search?.before(picker);
    if(search)search.hidden=true;
    host.dataset.nativeMounted='true';count++;
  });
  return count;
}

/** Keep status colors but make neutral interactive buttons use HA native styling. */
export function enhanceButtons(root, {selector='button:not([role=tab]):not(.sort):not([data-model-select]):not([data-page]):not([data-diff-mode])'}={}) {
  if (!nativeAvailable('ha-button'))return 0;
  ensureNativeFormStyles(root);
  let count=0;
  root.querySelectorAll(selector).forEach(source=>{
    if (source.dataset.nativeMounted || source.hidden || source.classList.contains('copy-icon') || source.closest('.model-table') || source.closest('.suggestions')) return;
    const control=document.createElement('ha-button');
    control.variant=source.classList.contains('danger')?'danger':source.classList.contains('primary')?'brand':'neutral';
    control.appearance=source.classList.contains('primary')?'filled':'outlined';
    control.disabled=source.disabled;
    control.textContent=source.textContent;
    control.className='ep-native-button';
    control.setAttribute('aria-label',source.getAttribute('aria-label')||source.textContent.trim());
    control.addEventListener('click',e=>{e.preventDefault();source.click();});
    source.before(control);
    source.hidden=true;
    source.dataset.nativeMounted='true';count++;
  });
  return count;
}

/** Retry enhancement for components that Home Assistant registers lazily.
 * Bounded retries keep controls functional and avoid importing private HA chunks.
 * Reusing an already-enhanced control is prevented by data-native-mounted.
 */
const retryState = new WeakMap();
export function scheduleNativeEnhancement(root, enhance) {
  if (!root || typeof enhance !== 'function' || typeof setTimeout !== 'function') return;
  const previous = retryState.get(root);
  if (previous) {
    previous.enhance = enhance;
    return;
  }
  const record = {enhance, timers:[]};
  retryState.set(root,record);
  for (const delay of [250,1200,3500]) {
    record.timers.push(setTimeout(()=>{
      if (root.host?.isConnected) record.enhance();
      if (delay===3500) retryState.delete(root);
    },delay));
  }
}
