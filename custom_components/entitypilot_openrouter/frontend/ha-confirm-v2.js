/* EntityPilot confirmation UX based on Home Assistant's ha-dialog and ha-button.
 * Never use browser confirm/alert/prompt. Rendering is deliberately plain text.
 */
export function confirmWithHass(host, {title='Confirm Action', message='', confirmLabel='Confirm', dangerous=false, expectedName=null}={}) {
  return new Promise(resolve => {
    const root=host.shadowRoot || host;
    if (!root) { resolve(false); return; }
    // HA sometimes lazy-loads the dialog component on custom-panel routes.
    // Use it when registered; otherwise show a theme-styled HTML dialog rather
    // than a browser alert/confirm that would break the configured workflow.
    const nativeHa=Boolean(customElements.get('ha-dialog'));
    const dialog=document.createElement(nativeHa?'ha-dialog':'dialog');
    if(nativeHa){
      dialog.setAttribute('header-title',title);
      dialog.setAttribute('width','small');
      dialog.style.setProperty('--mdc-dialog-min-width','min(92vw,420px)');
    }else{
      dialog.setAttribute('aria-label',title);
      dialog.style.cssText='max-width:min(92vw,470px);width:420px;box-sizing:border-box;background:var(--ha-card-background,var(--card-background-color));color:var(--primary-text-color);border:1px solid var(--divider-color);border-radius:18px;padding:22px 26px;box-shadow:0 18px 48px #0006';
      const header=document.createElement('h2');header.textContent=title;
      header.style.cssText='font:700 21px/1.4 Roboto,Arial,sans-serif;margin:0 0 12px';
      dialog.append(header);
    }
    const content=document.createElement('div');
    content.style.cssText='padding:12px 4px 18px;color:var(--primary-text-color);line-height:1.6;white-space:pre-wrap';
    const notice=document.createElement('p');notice.textContent=message;content.append(notice);
    let input=null;
    if(expectedName!==null){
      const label=document.createElement('label');label.textContent='Type the exact Agent Name to delete it';
      label.style.cssText='display:block;margin:12px 0 8px;font-weight:650';
      input=document.createElement('input');input.type='text';input.autocomplete='off';
      input.setAttribute('aria-label','Confirm Agent Name');input.placeholder=expectedName;
      input.style.cssText='width:100%;box-sizing:border-box;padding:12px;border:1px solid var(--divider-color);border-radius:8px;background:var(--card-background-color);color:var(--primary-text-color);font:inherit';
      const note=document.createElement('small');note.textContent='This permanently removes the agent, its run history, saved drafts and configuration revisions. This cannot be undone.';
      note.style.cssText='display:block;margin-top:8px;color:var(--secondary-text-color)';
      content.append(label,input,note);
    }
    dialog.append(content);
    const footer=document.createElement(nativeHa?'ha-dialog-footer':'div');
    if(nativeHa)footer.slot='footer';
    else footer.style.cssText='display:flex;justify-content:flex-end;gap:12px;margin-top:18px';
    const cancel=document.createElement(nativeHa?'ha-button':'button');
    if(nativeHa)cancel.slot='secondaryAction';
    cancel.textContent='Cancel';
    cancel.setAttribute('appearance','plain');
    const proceed=document.createElement(nativeHa?'ha-button':'button');
    if(nativeHa)proceed.slot='primaryAction';
    proceed.textContent=confirmLabel;
    if(!nativeHa){
      const style='font:inherit;border:1px solid var(--divider-color);background:var(--secondary-background-color,var(--card-background-color));color:var(--primary-text-color);padding:10px 16px;border-radius:9px;cursor:pointer';
      cancel.style.cssText=style;proceed.style.cssText=style+';border-color:var(--primary-color)';
    }
    if(dangerous){proceed.style.color='var(--error-color)';proceed.style.setProperty('--mdc-theme-primary','var(--error-color)');}
    if(input){proceed.disabled=true;input.addEventListener('input',()=>{proceed.disabled=input.value!==expectedName;});}
    footer.append(cancel,proceed);dialog.append(footer);
    let settled=false;
    const finish=value=>{if(settled)return;settled=true;dialog.open=false;dialog.remove();resolve(value);};
    cancel.addEventListener('click',()=>finish(false));
    proceed.addEventListener('click',()=>{if(input&&input.value!==expectedName)return;finish(true);});
    dialog.addEventListener('closed',()=>finish(false),{once:true});
    dialog.addEventListener('close',()=>finish(false),{once:true});
    root.append(dialog);
    if(nativeHa)dialog.open=true;else dialog.showModal();
    if(input)requestAnimationFrame(()=>input.focus());
  });
}
