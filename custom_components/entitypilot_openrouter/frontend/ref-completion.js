/* EntityPilot Prompt-only ref() completion source.
 * This module has no Home Assistant or CodeMirror imports. The native editor
 * adapter delegates every context other than ref('...') to Home Assistant.
 */

export function refArgumentAtCursor(documentText, position) {
  if (typeof documentText !== 'string' || !Number.isInteger(position) ||
      position < 0 || position > documentText.length) return null;
  const before = documentText.slice(0, position);
  // The cursor must be inside an unclosed Jinja expression; prose containing
  // the word "ref" is deliberately outside this completion scope.
  const expressionStart = Math.max(before.lastIndexOf('{{'), before.lastIndexOf('{%'));
  if (expressionStart < 0 || before.slice(expressionStart + 2).includes('}}') ||
      before.slice(expressionStart + 2).includes('%}')) return null;
  const expression = before.slice(expressionStart + 2);
  const match = /(?:^|[^\w.])ref\s*\(\s*(['"])([a-z0-9_.]*)$/i.exec(expression);
  if (!match) return null;
  return { from: position - match[2].length, typed: match[2] };
}

export function refEntityCompletions(context, hass) {
  if (!context?.state?.doc || !Number.isInteger(context.pos)) return undefined;
  const doc = context.state.doc.toString();
  const argument = refArgumentAtCursor(doc, context.pos);
  if (!argument) return undefined; // Delegate all unknown contexts to native HA.
  const states = hass?.states || {};
  const registered = hass?.entities || {};
  const ids = new Set([...Object.keys(states), ...Object.keys(registered)]);
  const prefix = argument.typed.toLowerCase();
  const matches = [...ids].filter(id => /^[a-z_]+\.[a-z0-9_]+$/i.test(id) &&
    id.toLowerCase().startsWith(prefix)).sort((a,b)=>a.localeCompare(b)).slice(0,150);
  return {
    from: argument.from,
    options: matches.map(id => ({
      label: id, type: 'variable', apply: id,
      detail: states[id]?.attributes?.friendly_name || registered[id]?.name || registered[id]?.original_name || 'Entity',
    })),
    validFor: /^[a-zA-Z0-9_.]*$/,
  };
}

/** Compatibility-specific glue: leave HA's code editor and other sources intact. */
export function installRefCompletion(editor, hass) {
  if (!editor || editor.__entitypilotRefCompletion) return false;
  // HA 2026.x implements this as a prototype method used to build its own
  // autocompletion override source. It is not a public API: fail closed.
  const native = editor._entityCompletions;
  if (typeof native !== 'function') return false;
  editor._entityCompletions = function(context) {
    const result = refEntityCompletions(context, editor.hass || hass);
    return result === undefined ? native.call(this, context) : result;
  };
  editor.__entitypilotRefCompletion = true;
  return true;
}
