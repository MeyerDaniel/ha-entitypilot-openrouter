/* EntityPilot Home Assistant frontend compatibility profiles.
 * Home Assistant's internal ha-* components are not a versioned public API.
 * The Core CalVer is a diagnostic hint; registered component capabilities and
 * the normal value/event contract are still checked at runtime.
 * Do not declare a release "tested" until an actual HA frontend has passed a
 * documented version-specific compatibility test matrix.
 */
export const RECOMMENDED_CORE_BASELINE = '2026.5.0';
export const NATIVE_COMPONENTS = Object.freeze([
  {id:'code_editor',label:'Code Editor',tag:'ha-code-editor'},
  {id:'entity_selector',label:'Entity Selector',tag:'ha-selector'},
  {id:'text_input',label:'Text Input',tag:'ha-input'},
  {id:'checkbox',label:'Checkbox',tag:'ha-checkbox'},
  {id:'search_input',label:'Search Input',tag:'ha-input-search'},
  {id:'button',label:'Button',tag:'ha-button'},
]);

/** Parse HA CalVer without treating pre-releases as stable. Returns null for dev/unknown. */
export function parseHACoreVersion(input) {
  if (typeof input !== 'string') return null;
  const match = input.trim().match(/^(\d{4})\.(\d{1,2})(?:\.(\d+))?([a-z][a-z0-9.\-]*)?$/i);
  if (!match) return null;
  const year=Number(match[1]),month=Number(match[2]),patch=Number(match[3]||0);
  if (!Number.isSafeInteger(year)||year<2015||month<1||month>12||!Number.isSafeInteger(patch)) return null;
  return {year,month,patch,prerelease:Boolean(match[4]),raw:input.trim()};
}
export function compareHACoreVersions(left,right) {
  const a=parseHACoreVersion(left),b=parseHACoreVersion(right);
  if (!a||!b) return null;
  for(const part of ['year','month','patch'])if(a[part]!==b[part])return Math.sign(a[part]-b[part]);
  if(a.prerelease!==b.prerelease)return a.prerelease?-1:1;
  return 0;
}

/** An expected profile is NOT certification of a Core release or its frontend. */
export function compatibilityProfile(coreVersion) {
  const parsed=parseHACoreVersion(coreVersion);
  if(!parsed)return {id:'unknown',label:'Version Unknown',message:'Home Assistant Core version is unavailable or unrecognized. Runtime component checks and fallbacks remain active.'};
  if(parsed.prerelease)return {id:'prerelease',label:'Pre-release · Unverified',message:'This Home Assistant pre-release has not been certified. Native controls are selected by runtime capability; test editing and dialogs before production use.'};
  if(compareHACoreVersions(coreVersion,RECOMMENDED_CORE_BASELINE)<0)
    return {id:'legacy',label:'Legacy · Unverified',message:`Below the ${RECOMMENDED_CORE_BASELINE} recommended UI baseline. Registered native controls may work, but conventional fallbacks remain available.`};
  return {id:'expected',label:'Expected Compatible · Not Certified',message:'Core version is within the expected UI generation. Native controls are used only if registered; real-release compatibility is not certified by this check.'};
}

export function nativeComponentDiagnostics(root) {
  const registered = tag => typeof customElements!=='undefined' && Boolean(customElements.get(tag));
  const isMounted = tag => {
    const selector=`${tag}.ep-native-code,${tag}.ep-native-control,${tag}.ep-native-selector,${tag}.ep-native-button,${tag}.ep-native-entity-selector`;
    if(root?.querySelector?.(selector))return true;
    // EntityPilot sections and cards use shadow DOM. Query only their mounted
    // roots; absence in a section not yet opened is not a fallback failure.
    for(const child of root?.querySelectorAll?.('*')||[])
      if(child.shadowRoot?.querySelector?.(selector))return true;
    return false;
  };
  return NATIVE_COMPONENTS.map(component=>{
    const available=registered(component.tag);
    const active=isMounted(component.tag);
    return {...component,available,active,mode:!available?'fallback':active?'native_active':'native_available'};
  });
}

/** Report contains no credentials, configuration values, entity IDs, or device data. */
export function compatibilityReport(hass,root,{backendCoreVersion=null}={}) {
  const frontendCoreVersion=typeof hass?.config?.version==='string'?hass.config.version:null;
  const coreVersion=frontendCoreVersion||backendCoreVersion||null;
  return {
    coreVersion:coreVersion||'Unknown',
    frontendCoreVersion:frontendCoreVersion||'Unknown',
    backendCoreVersion:backendCoreVersion||'Unknown',
    versionMismatch:Boolean(frontendCoreVersion&&backendCoreVersion&&frontendCoreVersion!==backendCoreVersion),
    recommendedBaseline:RECOMMENDED_CORE_BASELINE,
    profile:compatibilityProfile(coreVersion),
    components:nativeComponentDiagnostics(root),
  };
}

/** Explain one diagnostic without claiming a live functional/compatibility test.
 * No entity IDs, credentials, request bodies or configuration data are exposed.
 */
export function compatibilityExplanation(report, selection) {
  if (selection === 'version') return {
    title:'Home Assistant Core Version',
    detail:`The frontend reports ${report.frontendCoreVersion}; the backend reports ${report.backendCoreVersion}. This compares release identifiers, not the actual frontend component API.`,
    caution:report.versionMismatch?'The frontend and backend versions disagree. Refresh the page and, if needed, restart Home Assistant.':'A matching version does not by itself verify frontend compatibility.'
  };
  if (selection === 'profile') return {
    title:'EntityPilot UI Profile',
    detail:report.profile.message,
    caution:'Expected Compatible is an estimate based on the Core release number, not certification against a real Home Assistant installation.'
  };
  if (selection === 'baseline') return {
    title:'Recommended UI Baseline',
    detail:`${report.recommendedBaseline} is a recommendation for modern native UI capabilities, not an enforced minimum version.`,
    caution:'On older versions EntityPilot uses registered controls where possible, with standard input fallbacks.'
  };
  if (selection === 'mismatch') return {
    title:'Version Discrepancy',
    detail:`Frontend: ${report.frontendCoreVersion}. Backend: ${report.backendCoreVersion}.`,
    caution:'Reload Home Assistant and recheck. Different versions can reflect a stale browser frontend after a Core upgrade.'
  };
  const component=report.components.find(item=>item.id===selection);
  if (!component) return null;
  const detail=component.mode==='fallback'
    ? `The browser has not registered <${component.tag}>. EntityPilot uses a conventional control when its screen offers one.`
    : component.mode==='native_active'
    ? `<${component.tag}> is registered and a matching EntityPilot native control is currently mounted in the interface.`
    : `<${component.tag}> is registered, but no matching native control is mounted on the currently loaded screens. Open the relevant editor and recheck.`;
  return {
    title:component.label,
    detail,
    caution:'This checks registration and mounting only. It does not test typing, autocomplete, selection events, theme rendering, or full release compatibility.'
  };
}
