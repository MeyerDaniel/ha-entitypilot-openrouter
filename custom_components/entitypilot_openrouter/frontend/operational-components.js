import {helpHref,REPO_URL} from './help-links.js?v=3.3.15';
/* EntityPilot v3.3.11 operational components for the native application.
 * Legacy Lovelace cards are also distributed in examples/dashboard/www.
 * All execution, approval and write-safety decisions remain server-side.
 */
import {confirmWithHass} from './ha-confirm-v2.js';
import {enhanceFormControls,enhanceButtons,nativeAvailable} from './native-ui-adapter.js?v=3.3.15';
(() => {
  'use strict';
  const DOMAIN = 'entitypilot_openrouter';
  const DEFAULT_SELECTOR = 'select.entitypilot_openrouter_active_agent';
  const DEFAULT_DIRECTORY = 'sensor.entitypilot_openrouter_directory';

  const CSS = `
    :host { display:block; color:var(--primary-text-color); user-select:text; -webkit-user-select:text; }
    :host *:not(button):not(select) { user-select:text; -webkit-user-select:text; }
    ha-card { display:block; padding:17px 18px; background:var(--ha-card-background,var(--card-background-color)); border-radius:var(--ha-card-border-radius,12px); }
    h2 { font-size:1.3rem; margin:0; font-weight:600; }
    .head { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; margin-bottom:13px; }
    .muted { color:var(--secondary-text-color); font-size:.98rem; }
    .small {font-size:.91rem;} .bold {font-weight:600;} .desc {margin-top:6px;}
    .row {display:flex; align-items:center; flex-wrap:wrap; gap:9px;} .between {justify-content:space-between;}
    .controls {display:grid;grid-template-columns:minmax(240px,1fr) auto; gap:18px;align-items:end;}
    .controls .buttons {display:flex;gap:8px;flex-wrap:wrap;align-items:center;}
    .field {display:flex; flex-direction:column;gap:6px;} label {font-size:.98rem;color:var(--secondary-text-color);}
    ha-card.controls-unframed{padding:0;background:transparent;border:0;box-shadow:none;}
    .controls-unframed .head,.controls-unframed .agent-name,.controls-unframed .agent-subtitle,.controls-unframed .agent-selection-heading{display:none!important;}
    .controls-unframed .controls{grid-template-columns:minmax(200px,1fr) auto;align-items:center;gap:18px;}
    .controls-unframed .agent-selection{max-width:940px;padding:0;border:0;border-radius:0;box-shadow:none;background:transparent;}
    .controls-unframed .agent-selection select,.controls-unframed .agent-search-input{width:100%;max-width:940px;border:2px solid var(--primary-color,#e0a124);box-shadow:0 0 0 1px color-mix(in srgb,var(--primary-color) 14%,transparent);}
    .controls-unframed .field{margin:0;}
    .controls-unframed .notice,.controls-unframed .row{display:none;}
    .agent-selection {padding:13px 15px 15px;border:2px solid var(--primary-color,#e0a124);border-radius:12px;
      background:var(--secondary-background-color,var(--card-background-color));
      box-shadow:inset 4px 0 0 var(--primary-color,#e0a124);}
    .agent-selection .agent-selection-heading {display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;}
    .agent-selection label {font-weight:750;color:var(--primary-text-color);font-size:1rem;}
    .agent-selection .agent-selection-mark {display:inline-flex;align-items:center;gap:5px;border-radius:99px;
      padding:4px 9px;background:var(--primary-color,#e0a124);color:var(--text-primary-color,#fff);
      font-size:.75rem;font-weight:750;letter-spacing:.045em;}
    .agent-selection .agent-name {font-size:1.22rem;font-weight:800;line-height:1.25;overflow-wrap:anywhere;}
    .agent-selection .agent-subtitle {font-size:.83rem;color:var(--secondary-text-color);margin-top:3px;}
    .agent-selection select,.agent-search-input {border:2px solid var(--primary-color,#e0a124);background:var(--card-background-color);
      color:var(--primary-text-color);font-family:inherit;font-size:1.13rem;font-weight:700;padding:14px 13px;min-height:51px;border-radius:9px;}
    .ep-native-agent-picker{display:block;width:100%;min-height:45px;}
    .agent-search-input[hidden]{display:none!important;}
    .agent-combobox{position:relative;width:100%;min-width:0;}
    .agent-search-input{display:block;width:100%;box-sizing:border-box;padding-right:36px;}
    .agent-options{position:absolute;z-index:50;top:calc(100% + 5px);left:0;right:0;max-height:290px;overflow:auto;
      padding:5px;background:var(--card-background-color,#16131c);border:1px solid var(--primary-color,#d6a44b);
      border-radius:10px;box-shadow:0 14px 30px #0008;}
    .agent-options[hidden]{display:none;}
    .agent-options button{display:block;width:100%;white-space:normal;overflow-wrap:anywhere;text-align:left;border:0;border-radius:6px;
      background:transparent;padding:11px 12px;min-height:40px;}
    .agent-options button:hover,.agent-options button.active{background:var(--secondary-background-color,var(--card-background-color));}
    .agent-options .no-options{padding:10px 12px;color:var(--secondary-text-color);font-size:.9rem;}
    .agent-search-input:focus-visible{outline:2px solid var(--primary-color,#dda344);outline-offset:1px;}
    select {box-sizing:border-box; width:100%;min-width:0; background:var(--card-background-color);color:var(--primary-text-color);border:1px solid var(--divider-color);border-radius:9px;padding:12px;font-size:1.06rem;}
    button {border:1px solid var(--divider-color); background:var(--card-background-color);color:var(--primary-text-color);font:inherit;font-size:1rem;cursor:pointer;border-radius:9px;padding:10px 13px;white-space:nowrap;min-height:38px;}
    button:hover:not(:disabled) {filter:brightness(.95);}
    button:focus-visible,a:focus-visible,select:focus-visible {outline:2px solid var(--primary-color);outline-offset:2px;}
    button:disabled {opacity:.42;cursor:not-allowed;}
    button.primary {background:var(--primary-color,#03a9f4);color:var(--text-primary-color,#fff);border-color:var(--primary-color,#03a9f4);font-weight:600;}
    button.positive {background:var(--success-color,#2e7d32);color:white;border-color:var(--success-color,#2e7d32);font-weight:600;}
    button.negative {background:var(--error-color,#c62828);color:#fff;border-color:var(--error-color,#c62828);font-weight:600;}
    button.negative-outline {border-color:var(--error-color,#c62828);color:var(--error-color,#c62828);}
    button.chosen-ok {background:var(--success-color,#2e7d32);color:#fff;border-color:var(--success-color,#2e7d32);}
    button.chosen-no {background:var(--error-color,#c62828);color:#fff;border-color:var(--error-color,#c62828);}
    .notice {font-size:.98rem;color:var(--secondary-text-color);margin-top:12px;}
    .error {color:var(--error-color,#c62828);margin-top:10px;font-size:.98rem;}
    .validation-diagnostic {border:1px solid var(--error-color,#c62828);border-radius:10px;padding:13px 14px;margin-top:14px;overflow-wrap:anywhere;}
    .validation-diagnostic .diagnostic-title {font-size:1.07rem;font-weight:700;color:var(--error-color,#c62828);margin-bottom:8px;}
    .validation-diagnostic .diagnostic-line {margin:6px 0;line-height:1.5;}
    .validation-diagnostic .diagnostic-label {font-weight:650;}
    .validation-diagnostic .diagnostic-item {border-top:1px solid var(--divider-color);padding-top:10px;margin-top:10px;}
    .validation-diagnostic .diagnostic-item-title {font-weight:650;margin-bottom:4px;}
    .validation-diagnostic .diagnostic-item p {margin:5px 0;}
    .validation-diagnostic code {font-size:.94em;overflow-wrap:anywhere;}
    .validation-diagnostic .diagnostic-safety {font-weight:600;margin-top:12px;}
    .validation-diagnostic .diagnostic-muted {color:var(--secondary-text-color);font-size:.92rem;}
    .success-text {color:var(--success-color,#2e7d32);} .warn {color:var(--warning-color,#d18814);}
    .overview {display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px 22px;}
    .metric {min-width:0;} .metric .name {font-size:.93rem;color:var(--secondary-text-color);margin-bottom:5px;}
    .metric .value {font-size:1.13rem;font-weight:600;overflow-wrap:anywhere;}
    .metric .detail {font-size:.88rem;color:var(--secondary-text-color);margin-top:3px;overflow-wrap:anywhere;}
    a {color:var(--primary-color);text-decoration:none;} a:hover {text-decoration:underline;}
    .pill {display:inline-flex;padding:5px 10px;border:1px solid var(--divider-color);border-radius:18px;font-size:.89rem;}
    .pill.pending {border-color:var(--warning-color,#d18814);color:var(--warning-color,#d18814);}
    .pill.good {border-color:var(--success-color,#2e7d32);color:var(--success-color,#2e7d32);}
    .state-chip {display:inline-flex;align-items:center;justify-content:center;width:fit-content;gap:4px;border-radius:16px;padding:5px 10px;border:1px solid transparent;font-size:.85rem;line-height:1.2;font-weight:750;white-space:nowrap;letter-spacing:.01em;}
    .state-chip.live {background:#D1FAE5;color:#064E3B;border-color:#34D399;}
    .state-chip.failure {background:#FEE2E2;color:#991B1B;border-color:#F87171;}
    .state-chip.pending {background:#FEF3C7;color:#92400E;border-color:#FBBF24;}
    .state-chip.neutral {background:var(--secondary-background-color,var(--card-background-color));color:var(--primary-text-color);border-color:var(--divider-color);}
    .state-chip.urgent {background:#FEE2E2;color:#991B1B;border-color:#F87171;}
    .state-label-row {display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
    .state-label-note {font-size:.85rem;color:var(--secondary-text-color);}
    .global-summary .table-wrap {margin-top:10px;}
    .global-summary td {vertical-align:middle;}
    .global-summary td:nth-child(3),.global-summary td:nth-child(4) {font-variant-numeric:tabular-nums;}
    .global-summary .summary-action {padding:6px 11px;min-height:30px;font-weight:600;color:var(--primary-color);}
    .global-summary .summary-footer {display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:10px;flex-wrap:wrap;}
    .global-summary .summary-footer button {font-size:.89rem;padding:7px 11px;}
    .global-summary .count {color:var(--secondary-text-color);font-size:.89rem;}
    .global-summary .urgent-time {color:#EF4444;font-weight:750;}
    .global-summary .status-line {display:flex;align-items:center;gap:7px;flex-wrap:wrap;}
    .global-summary .summary-link {display:inline-block;font-weight:650;}
    .global-summary .cell-detail {white-space:nowrap;}
    /* Pending approvals and proposal decisions are full-width touch targets on
       phones. Desktop tables remain unchanged; no horizontal swipe needed. */
    .pending-review-cards,.proposal-mobile-cards{display:none;}
    .pending-review-card,.proposal-mobile-card{box-sizing:border-box;min-width:0;border:1px solid var(--divider-color);
      border-radius:11px;padding:14px;background:var(--ha-card-background,var(--card-background-color));overflow-wrap:anywhere;}
    .pending-review-cards,.proposal-mobile-cards{flex-direction:column;gap:12px;margin-top:12px;}
    .mobile-review-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap;}
    .mobile-review-id{font-size:.79rem;color:var(--secondary-text-color);overflow-wrap:anywhere;margin-top:5px;}
    .mobile-review-meta{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;margin:13px 0;}
    .mobile-review-field{display:flex;flex-direction:column;gap:4px;min-width:0;overflow-wrap:anywhere;}
    .mobile-review-label{font-size:.81rem;color:var(--secondary-text-color);}
    .mobile-review-value{font-weight:650;overflow-wrap:anywhere;}
    .mobile-review-action{box-sizing:border-box;display:flex;align-items:center;justify-content:center;width:100%;
      min-height:44px;padding:11px;border-radius:9px;background:var(--primary-color);color:var(--text-primary-color,#fff);
      font-weight:750;text-decoration:none;}
    .proposal-mobile-card .mobile-review-heading{font-size:1.07rem;font-weight:750;overflow-wrap:anywhere;}
    .proposal-mobile-card .mobile-review-section{border-top:1px solid var(--divider-color);padding-top:11px;margin-top:11px;min-width:0;}
    .proposal-mobile-card .mobile-review-section > .mobile-review-label{margin-bottom:7px;}
    .proposal-mobile-card .choices{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:12px;}
    .proposal-mobile-card .choices button{min-width:0;min-height:46px;font-weight:700;white-space:normal;}
    .proposal-mobile-card .comparison{min-width:0;}
    @media (max-width:740px) {
      .global-summary.pending-review-summary .pending-review-desktop,
      .proposal-desktop-table {display:none!important;}
      .global-summary.pending-review-summary .pending-review-cards,
      .proposal-mobile-cards {display:flex;}
      .proposal-mobile-card .review-action-summary{min-width:0;}
      .confirm{align-items:stretch;}
      .confirm > button{width:100%;min-height:46px;}
      .footer-actions{width:100%;}
      .footer-actions button{flex:1 1 auto;min-height:44px;}
    }

    .table-wrap {width:100%;overflow-x:auto;} table {width:100%;border-collapse:collapse;text-align:left;font-size:.98rem;}
    th {color:var(--secondary-text-color);font-weight:600;font-size:.92rem;padding:9px 9px;border-bottom:1px solid var(--divider-color);}
    td {padding:12px 9px;border-bottom:1px solid var(--divider-color);vertical-align:top;}
    td:first-child,th:first-child {padding-left:0;} td:last-child,th:last-child {padding-right:0;}
    .cell-title {font-weight:600;} .cell-detail {color:var(--secondary-text-color);font-size:.87rem;margin-top:4px;overflow-wrap:anywhere;}
    .value-old {color:var(--secondary-text-color);}.value-new {font-weight:700;}
    .comparison {display:grid;grid-template-columns:1fr;gap:6px;min-width:125px;}
    .comparison-item {display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:9px 11px;border-radius:9px;}
    .comparison-item .value-label {font-size:.9rem;color:var(--secondary-text-color);white-space:nowrap;}
    .comparison-item .value-data {font-size:1.1rem;font-variant-numeric:tabular-nums;text-align:right;overflow-wrap:anywhere;}
    .comparison-item.recorded {background:var(--secondary-background-color,var(--card-background-color));border:1px solid var(--divider-color);}
    /* Like the Studio's unified diff: green for a proposed replacement and teal
       for the current live state. Tint the actual card color rather than using
       almost-white panels (which were glaring and unreadable in dark mode). */
    .comparison-item.proposed {background:var(--secondary-background-color,var(--card-background-color));border:1px solid var(--divider-color);color:var(--primary-text-color);}
    .comparison-item.live {background:var(--secondary-background-color,var(--card-background-color));border:1px solid var(--divider-color);color:var(--primary-text-color);}
    .comparison-item.proposed .value-label,.comparison-item.live .value-label{font-weight:750;color:var(--primary-text-color);}
    .comparison-item.proposed .value-data,.comparison-item.live .value-data{font-weight:700;color:var(--primary-text-color);}
    .comparison-item.live-changed {background:var(--secondary-background-color,var(--card-background-color));border:2px dashed var(--error-color);color:var(--primary-text-color);}
    .comparison-item.live-changed .value-label,.comparison-item.live-changed .value-data{color:var(--primary-text-color);font-weight:750;}
    /* Jinja proposals are complete service calls, NOT before/after entity writes.
       Keep their fixed action, target and validated data visible in compact form;
       full JSON and copy action are available without stretching the table. */
    .review-action-summary{display:flex;flex-direction:column;gap:7px;min-width:210px;max-width:100%;font-size:.94rem;overflow-wrap:anywhere;}
    .review-action-line{display:grid;grid-template-columns:61px minmax(0,1fr);gap:8px;align-items:baseline;}
    .review-action-label{color:var(--secondary-text-color);font-size:.85rem;}
    .review-action-value{font-weight:600;overflow-wrap:anywhere;}
    .review-action-data{font:inherit;font-size:.86rem;line-height:1.5;overflow-wrap:anywhere;}
    .review-action-data code{font-size:.91em;white-space:normal;overflow-wrap:anywhere;}
    .review-action-live{font-size:.86rem;color:var(--secondary-text-color);line-height:1.5;}
    .review-action-expand td{padding:0 9px 16px;border-bottom:1px solid var(--divider-color);}
    .review-action-details{border:1px solid var(--divider-color);border-radius:9px;padding:10px 13px;background:var(--secondary-background-color,var(--card-background-color));}
    .review-action-details summary{cursor:pointer;font-weight:650;color:var(--primary-text-color);font-size:.91rem;}
    .review-action-details pre{margin:10px 0 6px;padding:12px;border-radius:8px;overflow:auto;max-height:420px;white-space:pre-wrap;overflow-wrap:anywhere;
      color:var(--primary-text-color);background:var(--card-background-color);font-size:.85rem;line-height:1.5;}
    .review-action-details .copy-group{margin-top:5px;}
    .review-action-missing{font-size:.89rem;color:var(--error-color,#d65b5b);font-weight:650;overflow-wrap:anywhere;}
    .review-action-validation{margin-top:7px;font-size:.84rem;color:var(--secondary-text-color);}
    .inline-value {display:inline-flex;gap:5px;align-items:center;min-width:0;max-width:100%;flex-wrap:wrap;}
    [hidden]{display:none!important}
    .copy-icon {min-height:24px;min-width:24px;width:25px;height:25px;padding:2px;border-radius:5px;font-size:1rem;line-height:1;display:inline-flex;align-items:center;justify-content:center;flex:none;}
    .copy-icon:hover {background:var(--secondary-background-color);}
    .inline-model-link {font-size:.83rem;}
    .copy-group {display:inline-flex;gap:5px;align-items:center;flex-wrap:wrap;}
    .copy-status {font-size:.78rem;font-weight:650;color:#047857;white-space:nowrap;}
    .copy-status.fail {color:var(--error-color,#c62828);}
    .external-link {display:inline-flex;align-items:center;gap:4px;font-size:.86rem;white-space:nowrap;}
    .external-symbol {font-size:1.15em;line-height:1;font-weight:700;}
    .run-layout {display:grid;grid-template-columns:minmax(220px,300px) minmax(0,1fr);gap:16px;margin-top:16px;}
    /* Do not let the 540px scroll viewport shrink flex items: a compressed button
       clips its second line (the execution-status chip and review outcome). */
    .run-list {display:flex;flex-direction:column;gap:8px;max-height:540px;overflow-y:auto;scrollbar-gutter:stable;padding:0 3px 5px 0;}
    button.run-entry {box-sizing:border-box;flex:0 0 auto;min-height:104px;text-align:left;white-space:normal;padding:12px 13px;display:flex;flex-direction:column;align-items:stretch;justify-content:flex-start;gap:8px;width:100%;line-height:1.3;}
    .run-entry > .bold {display:block;line-height:1.35;}
    .run-entry .state-label-row {display:flex;align-items:center;min-height:26px;gap:8px;line-height:1.3;}
    .run-entry .state-chip {flex-shrink:0;}
    .run-entry .run-meta {line-height:1.35;}
    .run-entry .run-approval-meta {font-size:.81rem;color:var(--secondary-text-color);line-height:1.35;}
    .run-entry .state-chip {font-size:.76rem;padding:4px 7px;}
    button.run-entry.selected {border:2px solid var(--primary-color,#3B82F6);background:var(--secondary-background-color,var(--card-background-color));}
    .run-details {min-width:0;}
    .run-review-note {margin:10px 0;padding:10px 12px;background:var(--secondary-background-color,var(--card-background-color));border-left:3px solid var(--primary-color);border-radius:6px;font-size:.9rem;line-height:1.5;}
    .run-review-heading {display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:10px;} .run-details h3 {font-size:1.08rem;margin:16px 0 10px;}
    .run-details pre {white-space:pre-wrap;overflow-wrap:anywhere;max-height:420px;overflow:auto;padding:12px;background:var(--secondary-background-color,var(--card-background-color));border-radius:8px;font-size:.89rem;}
    .run-details details {border-top:1px solid var(--divider-color);padding-top:11px;margin-top:11px;}
    .run-details summary {cursor:pointer;font-weight:600;}
    .run-stat-grid {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;}
    .run-meta {font-size:.89rem;color:var(--secondary-text-color);overflow-wrap:anywhere;}
    .run-selected-label {font-weight:700;margin:0 0 8px;}

    @media (max-width:740px) {.run-layout {grid-template-columns:1fr;} .run-list {max-height:240px;} .run-stat-grid {grid-template-columns:repeat(2,minmax(0,1fr));}}
    .comparison-explainer {font-size:.92rem;color:var(--secondary-text-color);margin:0 0 9px;line-height:1.4;}
    .choices {display:flex;gap:6px;}.choices button {padding:8px 11px; min-width:37px;}
    .footer {display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:15px;}
    .footer-actions {display:flex;flex-wrap:wrap;gap:8px;}
    .confirm {margin-top:13px;border-top:1px solid var(--divider-color);padding-top:13px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;}
    .empty {padding:9px 0;color:var(--secondary-text-color);font-size:1rem;}
    .no-changes-reason {margin:12px 0 4px;padding:13px 15px;border:1px solid var(--divider-color);border-radius:9px;
      background:var(--secondary-background-color,var(--card-background-color));min-width:0;overflow-wrap:anywhere;}
    .no-changes-reason .reason-label {display:block;font-size:.9rem;color:var(--secondary-text-color);font-weight:650;margin-bottom:6px;}
    .no-changes-reason .reason-value {white-space:pre-wrap;line-height:1.55;overflow-wrap:anywhere;}
    .no-changes-link {margin-top:12px;color:var(--primary-color);background:transparent;border:0;padding:4px 0;
      min-height:32px;font-size:.98rem;font-weight:650;text-align:left;white-space:normal;}
    .no-changes-link:hover:not(:disabled) {text-decoration:underline;}

    .review-overview {border-top:1px solid var(--divider-color);margin-top:16px;padding-top:14px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;}
    .review-overview .metric .value {font-size:1.12rem;}
    ha-card.brand-card {padding:0;background:transparent;border:0;box-shadow:none;}
    .brand-banner {box-sizing:border-box;isolation:isolate;position:relative;min-height:156px;overflow:hidden;
      border-radius:14px;background:var(--ha-card-background,var(--card-background-color));color:var(--primary-text-color);display:flex;align-items:center;padding:25px 30px;
      border:1px solid var(--divider-color);}
    .brand-banner::before {content:"";position:absolute;inset:0;z-index:-2;background-position:center;
      background-size:cover;background-repeat:no-repeat;opacity:.76;}
    .brand-banner::after {content:"";position:absolute;inset:0;z-index:-1;
      background:linear-gradient(90deg,var(--ha-card-background,var(--card-background-color)) 0%,transparent 100%);}
    .brand-banner.flow::before {background-image:url('/entitypilot_openrouter/frontend/assets/entitypilot-gold-flow.webp');}
    .brand-banner.network::before {background-image:url('/entitypilot_openrouter/frontend/assets/entitypilot-gold-network.webp');}
    .brand-banner.compact {min-height:91px;padding:14px 26px;}
    .brand-banner .brand-copy {max-width:760px;}
    .brand-banner .brand-eyebrow {font-weight:750;text-transform:uppercase;letter-spacing:.15em;font-size:.76rem;color:var(--primary-color);}
    .brand-banner h2 {font-size:clamp(1.5rem,3vw,2.15rem);line-height:1.18;color:#fff;margin:7px 0;}
    .brand-banner.compact h2 {font-size:1.28rem;margin:4px 0;}
    .brand-banner p {margin:6px 0 10px;line-height:1.5;color:var(--primary-text-color);}
    .brand-banner a {color:var(--primary-color);font-weight:700;margin-right:22px;text-decoration:underline;text-underline-offset:3px;}
    @media (max-width:600px) {.brand-banner {padding:20px;min-height:140px;}.brand-banner::after {
      background:linear-gradient(90deg,var(--ha-card-background,var(--card-background-color)) 0%,transparent 100%);}}
    .audit-extras {border-top:1px solid var(--divider-color);margin-top:16px;padding-top:12px;}
    .audit-extras h3 {font-size:1.06rem;margin:5px 0 10px;font-weight:600;}
    .audit-extras details {font-size:.98rem;margin-top:10px;}
    .audit-extras summary {cursor:pointer;font-weight:600;}
    .audit-extras .audit-line {font-size:.96rem;overflow-wrap:anywhere;padding:4px 0;}
    .audit-extras code {font-size:.95rem;overflow-wrap:anywhere;}
    @media (max-width:800px) {.controls,.controls-unframed .controls {grid-template-columns:1fr;} .overview {grid-template-columns:repeat(2,minmax(0,1fr));} .review-overview {grid-template-columns:repeat(2,minmax(0,1fr));}}
    @media (max-width:470px) {.global-summary .summary-action{padding:5px 7px;} .review-overview {grid-template-columns:1fr;} td {padding:9px 5px;} button {font-size:.91rem;padding:9px 11px;} }
    /* Theme-responsive surfaces: branding must not override the selected HA theme. */
    .brand-banner,.brand-banner.compact {background:var(--ha-card-background,var(--card-background-color));color:var(--primary-text-color);border:1px solid var(--divider-color);}
    .brand-banner::before,.brand-banner::after {display:none!important;background:none!important;}
    .brand-banner h2,.brand-banner p {color:var(--primary-text-color);}
    .brand-banner .brand-eyebrow {color:var(--secondary-text-color);}
    .brand-banner a {color:var(--primary-color);}
    .run-review-note {border-left-color:var(--divider-color);}
    .comparison-item.proposed {background:var(--secondary-background-color,var(--card-background-color));border-color:var(--divider-color);}
    .comparison-item.live {background:var(--secondary-background-color,var(--card-background-color));border-color:var(--divider-color);}
    .comparison-item.live-changed {border-color:var(--error-color);background:var(--secondary-background-color,var(--card-background-color));}
    .agent-options button:hover,.agent-options button.active {background:var(--secondary-background-color,var(--card-background-color));}
  `;
  function elem(tag, cls, txt) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (txt !== undefined && txt !== null) node.textContent = String(txt);
    return node;
  }
  async function copyText(value) {
    const content=String(value??'');
    try {
      if(navigator.clipboard?.writeText) {await navigator.clipboard.writeText(content);return true;}
    } catch(_error) { /* Insecure or blocked contexts use the fallback. */ }
    // No dialog: use an off-screen textarea for older Home Assistant WebViews.
    const field=document.createElement('textarea');
    field.value=content;field.setAttribute('readonly','');
    field.style.position='fixed';field.style.left='-9999px';field.style.opacity='0';
    const parent=document.body;
    if(!parent||typeof document.execCommand!=='function')return false;
    const previous=document.activeElement;
    try {
      parent.appendChild(field);field.focus();field.select();
      return document.execCommand('copy')===true;
    } catch(_error) {return false;}
    finally {field.remove();previous?.focus?.();}
  }
  function copyButton(value,label='Copy') {
    const group=elem('span','copy-group');
    const b=button('⧉','copy-icon',async()=>{
      const success=await copyText(value);
      status.textContent=success?'Copied!':'Copy failed';
      status.className=success?'copy-status':'copy-status fail';
      b.title=success?'Copied to clipboard':`${label} unavailable — check browser permissions`;
      b.setAttribute('aria-label',b.title);
      if(group._copyTimer)clearTimeout(group._copyTimer);
      group._copyTimer=setTimeout(()=>{status.textContent='';},2200);
    });
    b.title=label;b.setAttribute('aria-label',label);
    const status=elem('span','copy-status');status.setAttribute('role','status');
    status.setAttribute('aria-live','polite');
    group.appendChild(b);group.appendChild(status);
    return group;
  }
  function externalLink(url,label='Details') {
    const link=elem('a','external-link');link.href=url;
    link.target='_blank';link.rel='noopener noreferrer';
    link.title=`Open ${label} in a new tab`;
    link.appendChild(elem('span','',label));
    const icon=elem('span','external-symbol','↗');icon.setAttribute('aria-hidden','true');
    link.appendChild(icon);
    return link;
  }
  function valueWithCopy(value,label,linkUrl) {
    const outer=elem('span','inline-value');
    outer.appendChild(elem('span','',pretty(value)));
    if(value!==null&&value!==undefined&&value!=='')outer.appendChild(copyButton(value,label));
    if(linkUrl)outer.appendChild(externalLink(linkUrl,'Details'));
    return outer;
  }
  function openRouterModel(model) {
    if(typeof model!=='string'||!model.includes('/'))return null;
    const pieces=model.split('/');
    return `https://openrouter.ai/${encodeURIComponent(pieces[0])}/${pieces.slice(1).map(encodeURIComponent).join('/')}`;
  }
  function button(label, css, click, disabled=false) {
    const b=elem('button',css,label);
    b.type='button';b.disabled=!!disabled;
    b.addEventListener('click',click);
    return b;
  }
  function append(parent,...children) { children.filter(Boolean).forEach(n=>parent.appendChild(n));return parent; }
  function selectedAgent(hass, cfg) {
    const select=hass?.states?.[cfg.selector_entity||DEFAULT_SELECTOR];
    const directory=hass?.states?.[cfg.directory_entity||DEFAULT_DIRECTORY];
    const selectedId=select?.attributes?.config_entry_id||'';
    const pathname=window.location?.pathname||'';
    const link=/(?:\/console|\/run-history)\/?$/.test(pathname)?linkedTarget().agent:'';
    const id=link&&directory?.attributes?.assistants?.[link]?link:selectedId;
    return {id, select, directory, agent:directory?.attributes?.assistants?.[id]||null};
  }
  function pretty(v, fallback='—') {
    if(v===null||v===undefined||v==='')return fallback;
    if(typeof v==='object'){
      try{return JSON.stringify(v);}catch(_){return '[Unserializable value]';}
    }
    return String(v);
  }
  function displayTime(value, hass) {
    if (!value || ['unknown','unavailable','none'].includes(value)) return {absolute:'—',relative:'Not yet'};
    const date=new Date(value); if (Number.isNaN(date.getTime())) return {absolute:String(value),relative:'Unknown'};
    const locale=hass?.locale?.language||navigator.language||'en';
    const timeZone=hass?.config?.time_zone;
    const absolute=new Intl.DateTimeFormat(locale,{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',...(timeZone?{timeZone}:{})}).format(date);
    let seconds=Math.round((date.getTime()-Date.now())/1000);
    let unit='second', divisor=1;
    if (Math.abs(seconds)>=86400) {unit='day';divisor=86400;}
    else if (Math.abs(seconds)>=3600) {unit='hour';divisor=3600;}
    else if (Math.abs(seconds)>=60) {unit='minute';divisor=60;}
    const relative=new Intl.RelativeTimeFormat(locale,{numeric:'auto',style:'long'}).format(Math.round(seconds/divisor),unit);
    return {absolute,relative};
  }
  function timeRemaining(value) {
    const due=Date.parse(value||'');
    if(!Number.isFinite(due))return 'Unavailable';
    const milliseconds=due-Date.now();
    if(milliseconds<=0)return 'Expired';
    let minutes=Math.ceil(milliseconds/60000);
    const days=Math.floor(minutes/1440);minutes%=1440;
    const hours=Math.floor(minutes/60);minutes%=60;
    return [days?`${days}d`:null,(hours||days)?`${hours}h`:null,`${minutes}m`].filter(Boolean).join(' ');
  }
  function statusChip(status,kind='execution') {
    const key=String(status||'').toLowerCase();
    const ok=['ok','completed','success','submitted','partially_submitted','approved'].includes(key);
    const fail=['error','failed','invalid','expired','rejected','conflict','interrupted','verification_unknown'].includes(key);
    const pending=['pending','applying','running','validated','not_evaluated'].includes(key);
    const css=ok?'live':fail?'failure':pending?'pending':'neutral';
    const badge=elem('span','state-chip '+css,key==='ok'?'OK':humanStatus(status));
    badge.setAttribute('role','status');
    return badge;
  }
  // A historical "pending" snapshot is not proof of an actionable approval.
  // Resolve from durable outcome events first, then the original deadline and
  // current live proposal identity. Never infer "superseded" from recency alone.
  function archivedReview(run, live, detail=null) {
    const snapshot=detail?.review_snapshot||{};
    const outcome=run?.review_outcome||null;
    const expiresAt=run?.approval_expires_at||outcome?.expires_at||snapshot.expires_at||null;
    const createdAt=run?.approval_created_at||outcome?.created_at||snapshot.created_at||null;
    const decidedAt=outcome?.decided_at||null;
    const initial=run?.review_status||'not_evaluated';
    const latest=outcome?.status||initial;
    const transient=['pending','validated','applying'].includes(latest);
    if(!transient)return {status:latest,expiresAt,createdAt,decidedAt,
      note:outcome?.error|| (latest==='superseded'?'Explicitly replaced by a later proposal.':null),
      recorded:!!outcome};
    if(latest==='applying')return {status:'verification_unknown',expiresAt,createdAt,decidedAt,
      note:'A write was in progress in the last recorded event; verify target values manually.',recorded:false};
    if(latest==='validated')return {status:'submission_unrecorded',expiresAt,createdAt,decidedAt,
      note:'Validated at execution; a submission result was not recorded. This does not prove that no write occurred.',recorded:false};
    const deadline=Date.parse(expiresAt||'');
    if(Number.isFinite(deadline)&&deadline<=Date.now())return {status:'expired',expiresAt,createdAt,decidedAt,
      note:'The original approval deadline elapsed. No subsequent approval decision is recorded.',recorded:false};
    const liveAttrs=live?.attributes||{};
    if(live?.state==='pending'&&run?.proposal_id&&run.proposal_id===liveAttrs.proposal_id){
      const currentDue=Date.parse(liveAttrs.expires_at||'');
      if(Number.isFinite(currentDue)&&currentDue<=Date.now())return {status:'expired',expiresAt:expiresAt||liveAttrs.expires_at,
        createdAt,decidedAt,note:'Live approval deadline has elapsed; this proposal is no longer actionable.',recorded:false};
      return {status:'pending',expiresAt:expiresAt||liveAttrs.expires_at,createdAt,decidedAt,
        note:'Current proposal is still awaiting a decision.',recorded:!!outcome};
    }
    if(!live||['unknown','unavailable'].includes(live.state))return {status:'unverified',expiresAt,createdAt,decidedAt,
      note:'Current approval state is unavailable; this historical snapshot does not confirm an actionable approval.',recorded:false};
    return {status:'not_actionable',expiresAt,createdAt,decidedAt,
      note:'Historical pending snapshot; this is not the current actionable proposal. No supersession or final decision is inferred.',recorded:false};
  }
  function reviewChip(info) {
    const labels={not_actionable:'Not actionable',submission_unrecorded:'No submission record',not_submitted:'Not submitted',verification_unknown:'Verify writes',
      unverified:'Unverified'};
    const chip=statusChip(info.status,'approval');
    if(labels[info.status])chip.textContent=labels[info.status];
    return chip;
  }
  function reviewTimingLabel(info, hass) {
    if(!info.expiresAt)return 'Not recorded';
    if(info.status==='pending')return timeRemaining(info.expiresAt)+' remaining';
    const stamp=Date.parse(info.expiresAt);
    if(Number.isFinite(stamp)&&Date.now()>=stamp)return 'Expired '+displayTime(info.expiresAt,hass).relative;
    return 'Deadline '+displayTime(info.expiresAt,hass).relative;
  }
  // Cost is the provider-reported cost on THIS archived run, not the last-request sensor.
  function requestCost(usage) {
    const cost=usage?.cost;
    if(cost===null||cost===undefined||cost==='')return 'Not reported';
    const value=Number(cost);
    if(!Number.isFinite(value)||value<0)return 'Not reported';
    if(value===0)return '$0.00';
    if(value<1e-8)return '$'+value.toExponential(2);
    return '$'+(value<0.0001?value.toFixed(8).replace(/0+$/,'').replace(/\.$/,''):value.toFixed(6).replace(/0+$/,'').replace(/\.$/,''));
  }
  function approvalTiming(expiresAt) {
    const ts=Date.parse(expiresAt||'');
    if(!Number.isFinite(ts))return {label:'Unavailable',expired:false,urgent:false};
    const difference=ts-Date.now();
    if(difference<=0)return {label:'Expired '+displayTime(expiresAt).relative,expired:true,urgent:true};
    return {label:timeRemaining(expiresAt),expired:false,urgent:difference<=3600000};
  }
  // Dashboard routes depend on the user's dashboard URL, not a hard-coded /lovelace path.
  function linkedTarget() {
    if(!window.location?.search)return {};
    const query=new URLSearchParams(window.location.search);
    return {agent:query.get('entitypilot_agent')||'',run:query.get('entitypilot_run')||''};
  }
  function clearLinkedTarget() {
    if(!window.location?.search||!window.history?.replaceState)return;
    const url=new URL(window.location.href);
    url.searchParams.delete('entitypilot_agent');url.searchParams.delete('entitypilot_run');
    window.history.replaceState(null,'',url.pathname+url.search+url.hash);
  }
  function dashboardLink(view,entryId,runId='') {
    const pathname=window.location?.pathname||'/lovelace/overview';
    const base=pathname.replace(/\/(?:overview|console|operations|run-history|about)\/?$/,'').replace(/\/$/,'');
    const params=new URLSearchParams({entitypilot_agent:entryId});
    if(runId)params.set('entitypilot_run',runId);
    return `${base}/${view}?${params.toString()}`;
  }
  async function navigateToAgent(hass,view,entryId,runId='') {
    const directory=hass?.states?.[DEFAULT_DIRECTORY]?.attributes;
    if(!directory?.assistants?.[entryId])throw new Error('Agent no longer exists. Refresh the dashboard.');
    const label=Object.entries(directory.all_entries||{}).find(([,value])=>value===entryId)?.[0];
    if(!label)throw new Error('Agent is not selectable. Refresh the directory.');
    const current=hass?.states?.[DEFAULT_SELECTOR]?.attributes?.config_entry_id;
    if(current!==entryId)await hass.callService('select','select_option',{entity_id:DEFAULT_SELECTOR,option:label});
    const url=dashboardLink(view,entryId,runId);
    if(window.history?.pushState){
      window.history.pushState(null,'',url);
      window.dispatchEvent(new Event('location-changed'));
    }else if(window.location){window.location.href=url;}
  }
  function agentLabel(directory,id) {
    return directory?.assistants?.[id]?.name||'Unnamed agent';
  }
  function metric(label,value,detail) {
    const box=elem('div','metric');const val=elem('div','value');if(value && typeof value==='object' && typeof value.nodeType==='number')val.appendChild(value);else if(value && typeof value==='object' && value.tag)val.appendChild(value);else val.textContent=pretty(value);append(box,elem('div','name',label),val);
    if (detail) box.appendChild(elem('div','detail',detail)); return box;
  }
  function state(hass, entity) {return entity?hass?.states?.[entity]?.state:undefined;}
  function humanStatus(status) {return pretty(status).replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase());}
  function policyLabel(mode) {return ({ask:'Ask',agent:'Agent',invalid:'Invalid Policy'})[mode]||'Unknown';}
  function configured(sampling,key) {return Object.prototype.hasOwnProperty.call(sampling||{},key)?String(sampling[key]):'Provider default';}

  // Read-only explanation of an invalid LOCAL review. Never stages proposals or bypasses validation.
  function invalidReviewDetails(card, hass, agent, data) {
    if (data.status !== 'invalid' && !data.error) return;
    const box=elem('section','validation-diagnostic');
    box.appendChild(elem('div','diagnostic-title','Rejected by local validation'));
    function line(label,value) {
      const node=elem('div','diagnostic-line');
      append(node,elem('span','diagnostic-label',label+' '),elem('span','',value));
      box.appendChild(node);
    }
    line('Exact validation error:',data.error||'No error text was provided by the integration.');
    // This is the accepted model response, not the staged/validated change list.
    const debugId=agent?.entities?.response_debug;
    const debug=hass?.states?.[debugId]?.attributes||{};
    const response=debug.validation_status==='accepted'?debug.parsed_response:null;
    const proposals=Array.isArray(response?.changes)?response.changes:[];
    const policy=agent?.configuration?.action_policy?.actions||{};
    if (!proposals.length) {
      box.appendChild(elem('div','diagnostic-muted','Original change values are unavailable. Inspect Last raw AI response for additional details.'));
    }
    for (const change of proposals) {
      if (!change || typeof change!=='object') continue;
      const name=typeof change.parameter==='string'?change.parameter:'Unknown parameter';
      const row=elem('div','diagnostic-item');
      row.appendChild(elem('div','diagnostic-item-title',name));
      row.appendChild(elem('p','',`AI requested: ${pretty(change.from)} → ${pretty(change.to)} (not applied)`));
      const def=policy[name];
      if (def) {
        row.appendChild(elem('p','',`Configured rule: ${boundary(def)}`));
        const from=Number(change.from),to=Number(change.to),max=Number(def.max_delta);
        if (def.type==='number' && Number.isFinite(from) && Number.isFinite(to) && Number.isFinite(max)) {
          const delta=Math.abs(to-from);
          const exceeded=delta>max+1e-7;
          row.appendChild(elem('p','',`Requested |Δ| = ${pretty(delta)}; maximum permitted |Δ| = ${pretty(max)} — ${exceeded?'VIOLATED':'within max_delta'}.`));
        }
      } else {
        row.appendChild(elem('p','',`No matching parameter is present in the exposed action policy.`));
      }
      if(change.reason)row.appendChild(elem('p','diagnostic-muted',`AI rationale: ${String(change.reason)}`));
      box.appendChild(row);
    }
    if(proposals.length)box.appendChild(elem('div','diagnostic-muted','The AI changes above are unvalidated diagnostics, not an approval proposal. The exact error above is the authoritative rejection reason. Other issues may also exist.'));
    box.appendChild(elem('div','diagnostic-safety','No approval is available for this rejected response; no change was staged. Correct the proposal or policy and run a new analysis.'));
    card.appendChild(box);
  }

  // Home Assistant sends the whole `hass` object after every state update, even
  // when none of a card's inputs changed. Rebuilding the card on those updates
  // detaches the page's scroll anchor and can move the document to the top.
  // Compare only the selected agent and the entity snapshots actually used by
  // each card. Include attributes so configuration/review changes are detected.
  function watchState(hass, entityId) {
    const entity=entityId&&hass?.states?.[entityId];
    return entity?[entity.state,entity.attributes||{},entity.last_updated||'']:null;
  }
  function watchSelected(hass, config, extraIds=[]) {
    const {id,agent}=selectedAgent(hass,config);
    return JSON.stringify([id,agent,
      extraIds.filter(Boolean).map(entityId=>[entityId,watchState(hass,entityId)])]);
  }
  function watchDirectoryReviews(hass, config) {
    const directory=hass?.states?.[config.directory_entity||DEFAULT_DIRECTORY]?.attributes;
    return JSON.stringify([directory,
      Object.values(directory?.assistants||{}).map(agent=>[
        agent.review_entity,watchState(hass,agent.review_entity)])]);
  }

  class BaseCard extends HTMLElement {
    constructor() {super();this.attachShadow({mode:'open'});this._config={};this._hass=null;this._error='';this._renderKey=null;}
    setConfig(config) {this._config=config||{};this._renderKey=null;this._render();}
    set hass(hass) {
      this._hass=hass;
      const key=this._hassRenderKey?.();
      if(key!==undefined&&key!==null&&this._renderKey===key)return;
      this._renderKey=key;
      this._render();
    }
    connectedCallback() {
      this._render();
      // Observe only this card's light shadow DOM; native controls are
      // progressively mounted after the existing event handlers are attached.
      if(typeof MutationObserver!=='undefined'&&!this._nativeObserver){
        this._nativeObserver=new MutationObserver(()=>{
          if(this._nativeScheduled)return;
          this._nativeScheduled=true;
          queueMicrotask(()=>{
            this._nativeScheduled=false;
            if(!this.isConnected)return;
            enhanceFormControls(this.shadowRoot,this._hass);
            enhanceButtons(this.shadowRoot,{selector:'.controls .buttons button, .head button:not([data-agent-option]), .row button:not(.positive):not(.negative):not(.negative-outline):not(.chosen-ok):not(.chosen-no)'});
          });
        });
        this._nativeObserver.observe(this.shadowRoot,{subtree:true,childList:true});
      }
    }
    disconnectedCallback(){this._nativeObserver?.disconnect();this._nativeObserver=null;}
    getCardSize() {return 3;}
    _shell(title) {
      const heading=elem('div','head');heading.appendChild(elem('h2','',title));
      // Keep the ha-card host and its stylesheet mounted. Replacing the entire
      // shadow root on every update can break browser scroll anchoring, and
      // discards keyboard focus/scroll state in unrelated parts of the page.
      if(!this._shellCard){
        const style=elem('style');style.textContent=CSS;
        this._shellCard=elem('ha-card');
        this.shadowRoot.replaceChildren(style,this._shellCard);
      }
      this._shellCard.replaceChildren(heading);
      return {card:this._shellCard,heading};
    }
    _message(card,text) {card.appendChild(elem('div','empty',text));}
    _renderError(card) {if(this._error)card.appendChild(elem('div','error',this._error));}
  }

  class ControlsCard extends BaseCard {
    constructor(){super();this._busy=false;this._ui=null;this._localOption=null;this._wantedOption=null;this._selectionSaving=false;this._optionsKey='';this._linkSynced='';}
    getCardSize(){return 3;}
    _selectedId() {
      const selectState=this._hass?.states?.[this._config.selector_entity||DEFAULT_SELECTOR];
      const directory=this._hass?.states?.[this._config.directory_entity||DEFAULT_DIRECTORY];
      const label=this._ui?.dropdown?.value||this._localOption||selectState?.state;
      // The directory map is authoritative even before HA publishes the updated selector state.
      const mapped=directory?.attributes?.all_entries?.[label];
      if (mapped && directory?.attributes?.assistants?.[mapped]) return mapped;
      // Never use an old config_entry_id after the user chose a different option.
      if (label===selectState?.state) return selectState?.attributes?.config_entry_id||'';
      return '';
    }
    async _run(windowChoice) {
      const id=this._selectedId();
      if(!id||this._busy)return;
      this._busy=true;this._error='';this._render();
      try {
        const request={type:`${DOMAIN}/jobs/agent/start`,agent_id:id};
        if(windowChoice)request.window=windowChoice;
        const result=await this._hass.callWS(request);
        this._job=result.job;
        this._error='';
        window.dispatchEvent(new Event('entitypilot-job-started'));
      }catch(err){this._error=String(err?.message||err);}
      finally{this._busy=false;this._render();}
    }
    async _saveSelection() {
      // Serialize rapid changes so a late response to an earlier selection cannot win.
      if(this._selectionSaving)return;
      this._selectionSaving=true;
      while(this._wantedOption!==null){
        const option=this._wantedOption;
        try {
          await this._hass.callService('select','select_option',{
            entity_id:this._config.selector_entity||DEFAULT_SELECTOR,option
          });
          if(this._wantedOption===option)this._wantedOption=null;
        } catch(err) {
          this._error=`Agent selection failed: ${String(err?.message||err)}`;
          this._wantedOption=null;
          this._localOption=null;
          break;
        }
      }
      this._selectionSaving=false;
      this._render();
    }
    _chooseAgent(label){
      if(!this._agentOptionNames?.includes(label))return;
      const ui=this._ui;
      this._error='';clearLinkedTarget();this._linkSynced='';
      this._localOption=label;this._wantedOption=label;
      if(ui?.dropdown)ui.dropdown.value=label;
      this._hideAgentOptions();this._render();
      void this._saveSelection();
    }
    _hideAgentOptions(){
      const ui=this._ui;if(!ui?.agentOptions)return;
      ui.agentOptions.hidden=true;
      ui.dropdown.setAttribute('aria-expanded','false');
      ui.dropdown.removeAttribute('aria-activedescendant');
      this._agentSearchOpen=false;this._agentMatches=[];this._agentChoiceIndex=-1;
    }
    _highlightAgentOption(){
      const ui=this._ui;if(!ui?.agentOptions)return;
      const buttons=[...ui.agentOptions.querySelectorAll('button[data-agent-option]')];
      buttons.forEach((b,i)=>b.classList.toggle('active',i===this._agentChoiceIndex));
      const selected=buttons[this._agentChoiceIndex];
      if(selected){ui.dropdown.setAttribute('aria-activedescendant',selected.id);selected.scrollIntoView?.({block:'nearest'});}
      else ui.dropdown.removeAttribute('aria-activedescendant');
    }
    _showAgentOptions(query){
      const ui=this._ui;if(!ui?.agentOptions||ui.dropdown.disabled)return;
      const term=String(query||'').trim().toLocaleLowerCase();
      const matches=(this._agentOptionNames||[]).filter(name=>name.toLocaleLowerCase().includes(term)).slice(0,40);
      this._agentMatches=matches;this._agentChoiceIndex=-1;
      ui.agentOptions.replaceChildren(...(matches.length?matches.map((name,i)=>{
        const option=button(name,'',()=>this._chooseAgent(name));
        option.id='agent-option-'+i;option.setAttribute('role','option');
        option.setAttribute('data-agent-option',name);
        option.addEventListener('pointerdown',e=>e.preventDefault());
        return option;
      }):[elem('div','no-options','No matching agent')])) ;
      ui.agentOptions.hidden=false;this._agentSearchOpen=true;
      ui.dropdown.setAttribute('aria-expanded','true');
      ui.dropdown.removeAttribute('aria-activedescendant');
    }
    _render() {
      if(!this.shadowRoot)return;
      // Create the selector just once. Replacing its DOM on every HA state update
      // steals focus and can close the native option picker before a choice is made.
      const selectionOnly=!!this._config.selection_only;
      if(this._ui&&this._ui.selectionOnly!==selectionOnly)this._ui=null;
      if(!this._ui){
        const {card}=this._shell(selectionOnly?'Selected Agent':'Agent Control');
        if(this._config.app_mode)card.classList.add('controls-unframed');
        const layout=elem('div','controls');
        const field=elem('div','field agent-selection');
        const selectionHeading=elem('div','agent-selection-heading');
        append(selectionHeading,elem('label','','Selected EntityPilot Agent'),elem('span','agent-selection-mark','● SELECTED'));
        if(!this._config.app_mode)field.appendChild(selectionHeading);
        const searchable=!!this._config.app_mode;
        const dropdown=elem(searchable?'input':'select',searchable?'agent-search-input':'');
        dropdown.setAttribute('aria-label','Select EntityPilot agent');
        let agentOptions=null;
        if(searchable){
          dropdown.type='search';dropdown.autocomplete='off';dropdown.spellcheck=false;
          dropdown.setAttribute('role','combobox');dropdown.setAttribute('aria-autocomplete','list');
          dropdown.setAttribute('aria-controls','agent-options');dropdown.setAttribute('aria-expanded','false');
          dropdown.placeholder='Search agent by name…';
          agentOptions=elem('div','agent-options');agentOptions.id='agent-options';agentOptions.hidden=true;
          dropdown.addEventListener('focus',()=>this._showAgentOptions(''));
          dropdown.addEventListener('input',()=>this._showAgentOptions(dropdown.value));
          dropdown.addEventListener('keydown',event=>{
            if(event.key==='Escape'){
              if(this._agentSearchOpen){event.preventDefault();this._hideAgentOptions();dropdown.value=this._localOption||this._selectedAgentName||'';}
              return;
            }
            if(event.key==='ArrowDown'||event.key==='ArrowUp'){
              event.preventDefault();if(!this._agentSearchOpen)this._showAgentOptions(dropdown.value);
              const count=this._agentMatches?.length||0;
              if(count)this._agentChoiceIndex=(this._agentChoiceIndex+(event.key==='ArrowDown'?1:-1)+count)%count;
              this._highlightAgentOption();return;
            }
            if(event.key==='Enter'){
              event.preventDefault();const matches=this._agentMatches||[];
              const exact=(this._agentOptionNames||[]).find(n=>n.toLocaleLowerCase()===dropdown.value.trim().toLocaleLowerCase());
              const chosen=matches[this._agentChoiceIndex]||exact||(matches.length===1?matches[0]:null);
              if(chosen)this._chooseAgent(chosen);
              return;
            }
          });
          dropdown.addEventListener('blur',()=>setTimeout(()=>{
            if(!this._ui||this._ui.dropdown!==dropdown)return;
            this._hideAgentOptions();dropdown.value=this._localOption||this._selectedAgentName||'';
          },140));
        }else{
          dropdown.addEventListener('change',()=>{
            this._error='';clearLinkedTarget();this._linkSynced='';
            this._localOption=dropdown.value;this._wantedOption=dropdown.value;
            this._render();void this._saveSelection();
          });
        }
        const agentName=elem('div','agent-name','Select an agent');
        const agentDescription=elem('div','agent-subtitle','Active EntityPilot agent for this dashboard');
        if(!this._config.app_mode){field.appendChild(agentName);field.appendChild(agentDescription);}
        if(searchable){const combo=elem('div','agent-combobox');combo.appendChild(dropdown);combo.appendChild(agentOptions);field.appendChild(combo);}
        else field.appendChild(dropdown);
        const right=elem('div','field');if(!this._config.app_mode)right.appendChild(elem('label','','Run Analysis'));
        const buttons=elem('div','buttons');
        const run=button('▶ Run','primary',()=>this._run(null));
        buttons.appendChild(run);right.appendChild(buttons);
        if(selectionOnly){layout.style.gridTemplateColumns='1fr';layout.appendChild(field);}
        else append(layout,field,right);
        card.appendChild(layout);
        const links=elem('div','row');if(!selectionOnly)card.appendChild(links);
        const notice=elem('div','notice');if(!selectionOnly)card.appendChild(notice);
        const err=elem('div','error');card.appendChild(err);
        this._ui={card,dropdown,agentOptions,agentName,agentDescription,selectionOnly,run,notice,err,links};
      }
      const ui=this._ui;
      if(!this._hass){ui.dropdown.disabled=true;ui.notice.textContent='Connecting to Home Assistant…';return;}
      const {select,directory,id:effectiveId}=selectedAgent(this._hass,this._config);
      const linked=linkedTarget().agent;
      if(linked && effectiveId===linked && select?.attributes?.config_entry_id!==linked && this._linkSynced!==linked){
        const target=Object.entries(directory?.attributes?.all_entries||{}).find(([,v])=>v===linked)?.[0];
        if(target){this._linkSynced=linked;this._localOption=target;this._wantedOption=target;void this._saveSelection();}
      }
      const names=select?.attributes?.options||Object.keys(directory?.attributes?.all_entries||{});
      const optionsKey=JSON.stringify(names);
      this._agentOptionNames=[...names];
      if(this._optionsKey!==optionsKey){
        this._optionsKey=optionsKey;
        if(!this._config.app_mode)ui.dropdown.replaceChildren(...(names.length?names:['No assistants available']).map(name=>{
          const option=elem('option','',name);option.value=names.length?name:'';return option;
        }));
        else if(this._agentSearchOpen)this._showAgentOptions(ui.dropdown.value);
      }
      if(this._localOption && select?.state===this._localOption){this._localOption=null;}
      const linkedName=Object.entries(directory?.attributes?.all_entries||{}).find(([,v])=>v===effectiveId)?.[0];
      const desired=this._localOption||(linked&&linkedName?linkedName:select?.state)||names[0]||'';
      // Don't override an option being navigated using the keyboard.
      this._selectedAgentName=desired;
      if(this._config.app_mode && nativeAvailable('ha-selector') && names.length){
        if(!ui.nativeAgentPicker){
          const picker=document.createElement('ha-selector');
          picker.classList.add('ep-native-agent-picker');
          picker.hass=this._hass;
          picker.selector={select:{mode:'dropdown',options:names.map(name=>({value:name,label:name}))}};
          picker.value=desired;
          picker.setAttribute('aria-label','Selected EntityPilot Agent');
          picker.addEventListener('value-changed',event=>{
            const selected=event.detail?.value;
            if(typeof selected==='string'&&selected!==this._selectedAgentName&&this._agentOptionNames?.includes(selected))
              this._chooseAgent(selected);
          });
          ui.dropdown.before(picker);
          ui.dropdown.hidden=true;
          if(ui.agentOptions)ui.agentOptions.hidden=true;
          ui.nativeAgentPicker=picker;
        }else{
          ui.nativeAgentPicker.hass=this._hass;
          if(this._optionsKey===optionsKey)
            ui.nativeAgentPicker.selector={select:{mode:'dropdown',options:names.map(name=>({value:name,label:name}))}};
          if(ui.nativeAgentPicker.value!==desired)ui.nativeAgentPicker.value=desired;
        }
      }

      if(ui.dropdown.value!==desired && (this._config.app_mode?!this._agentSearchOpen:this.shadowRoot.activeElement!==ui.dropdown))ui.dropdown.value=desired;
      ui.dropdown.disabled=!names.length; // Never disable/recreate it during Run.
      const id=this._selectedId();
      ui.agentName.textContent=desired||'No active agent';
      ui.agentDescription.textContent=id?'Active agent · '+id:'Choose an agent to inspect its history or run an analysis';
      if(this._config.selection_only){ui.err.textContent=this._error||'';return;}
      const agent=directory?.attributes?.assistants?.[id];
      ui.links.replaceChildren();
      if(agent?.device_id){const link=elem('a','small','Open Device');link.href=`/config/devices/device/${encodeURIComponent(agent.device_id)}`;ui.links.appendChild(link);}
      if(agent?.device_id){const device=elem('span','copy-group');device.appendChild(elem('span','small',agent.device_id));device.appendChild(copyButton(agent.device_id,'Copy device ID'));ui.links.appendChild(device);}
      const status=agent?.review_entity?this._hass?.states?.[agent.review_entity]?.state:null;
      const blocked=status==='pending'||status==='applying';
      ui.run.disabled=this._busy||!id||blocked;
      ui.run.textContent=this._busy?'Running…':'▶ Run';
      ui.notice.textContent=blocked?'A proposal is awaiting review or being applied. Finish that decision before running again.':
        this._job?.agent_id===id?'Job started. Track its progress in the Task Status overview above, even after leaving this page.':
        'Run starts a backend-managed background task immediately. A duplicate run of this agent is rejected immediately.';
      ui.err.textContent=this._error||'';
    }
  }

  class OverviewCard extends BaseCard {
    connectedCallback() {super.connectedCallback();if(!this._ticker)this._ticker=setInterval(()=>this._tick(),60000);}
    _hassRenderKey(){
      const {agent}=selectedAgent(this._hass,this._config);
      const ids=agent?.entities||{};
      return watchSelected(this._hass,this._config,[...Object.values(ids),agent?.review_entity]);
    }
    _tick(){
      if(!this._clock)return;
      for(const item of this._clock.relatives){
        if(item.node)item.node.textContent=displayTime(item.value,this._hass).relative;
      }
      const {deadline,pending,expired,remaining}=this._clock;
      if(!deadline)return;
      const timing=approvalTiming(deadline);
      if(pending&&expired!==timing.expired){this._render();return;}
      if(remaining&&pending)remaining.textContent=timing.expired?
        'Expired '+displayTime(deadline,this._hass).relative:timing.label;
      else if(remaining&&expired)remaining.textContent='Expired '+displayTime(deadline,this._hass).relative;
    }
    disconnectedCallback() {if(this._ticker)clearInterval(this._ticker);this._ticker=null;}
    getCardSize(){return 4;}
    _render() {
      if(!this.shadowRoot)return;
      const {card,heading}=this._shell('Agent Status & Configuration');
      this._clock=null;
      const {id,agent}=selectedAgent(this._hass,this._config);
      if(!id||!agent){this._message(card,'Select an agent to see its status and configuration.');return;}
      const ids=agent.entities||{};
      const config=agent.configuration||{};
      const mode=config.action_policy?.mode||'unavailable';
      const approval=config.action_policy?.approval||null;
      const stats=elem('div','overview');
      const lastTime=state(this._hass,ids.last_execution);
      const successTime=state(this._hass,ids.last_success);
      const last=displayTime(lastTime,this._hass);
      const success=displayTime(successTime,this._hass);
      const lastMetric=metric('Last Execution',last.absolute,last.relative);
      const successMetric=metric('Last Successful Analysis',success.absolute,success.relative);
      append(stats,
        metric('Agent',agent.name||'Unknown',id),
        metric('Execution',statusChip(state(this._hass,ids.status)),'Analysis execution status'),
        lastMetric,
        successMetric,
        metric('Mode',policyLabel(mode),mode==='ask'?'Read-Only Analysis':'Validated Action Proposals'),
        metric('Approval Process',mode==='ask'?'Not Applicable':approval==='human'?'Human Approval':'No Approval — Automatic Execution','AI status=adjust is required for every Agent action'),
        metric('Configured Model',valueWithCopy(config.model,'Copy model',openRouterModel(config.model)),'Model Selected For Requests'),
        metric('OpenRouter API Key',config.api_key_hint||'Not Configured','Masked Key · First 3 / Last 3 Characters'),
        metric('Last Response Model',pretty(state(this._hass,ids.model)),'Actual Model Reported'));
      card.appendChild(stats);
      const identifier=elem('div','row');identifier.appendChild(elem('span','small','Agent ID:'));
      identifier.appendChild(valueWithCopy(id,'Copy agent ID'));card.appendChild(identifier);
      const review=this._hass?.states?.[agent.review_entity];
      const deadline=review?.attributes?.expires_at;
      const status=review?.state||'unavailable';
      const pending=mode==='agent'&&config.action_policy?.approval==='human'&&status==='pending';
      const hasApproval=!!review?.attributes?.proposal_id;
      const timing=approvalTiming(deadline);
      const changes=Array.isArray(review?.attributes?.changes)?review.attributes.changes:[];
      const reviewMetrics=elem('div','review-overview');
      this._clock={relatives:[{node:lastMetric.children[2],value:lastTime},
        {node:successMetric.children[2],value:successTime}],
        deadline,pending,expired:timing.expired,remaining:null};
      reviewMetrics.appendChild(metric('Approval Status',statusChip(pending&&timing.expired?'expired':status,'approval'),
        pending?'Human decision required':status==='expired'?'Approval window elapsed':'Most recent proposal outcome'));
      reviewMetrics.appendChild(metric('Proposed Changes',String(changes.length),
        pending?'Awaiting individual decisions':hasApproval?'Latest proposal':'No active proposal'));
      if(pending||hasApproval){
        reviewMetrics.appendChild(metric('Approval Due',displayTime(deadline,this._hass).absolute,
          'Proposal expiration · local time'));
        const label=pending?(timing.expired?'Expired '+displayTime(deadline,this._hass).relative:timing.label):
          status==='expired'?`Expired ${displayTime(deadline,this._hass).relative}`:humanStatus(status);
        const countdown=metric(pending?'Time Remaining':'Approval Timing',label,
          pending?'Until approval expires':status==='expired'?'Since expiration':'Review is no longer pending');
        if(timing.expired)countdown.classList.add('warn');
        reviewMetrics.appendChild(countdown);
        this._clock.remaining=countdown.children[1];
      }
      reviewMetrics.appendChild(metric('Pending Review',pretty(state(this._hass,ids.pending_change_count),'0'),
        pending&&!timing.expired?'Awaiting Administrator Decision':'No Actionable Pending Approval'));
      card.appendChild(reviewMetrics);
      const error=state(this._hass,ids.error);
      if(error&&!['none','unknown','unavailable'].includes(error))card.appendChild(elem('div','error',`Last Error: ${error}`));
    }
  }

  function boundary(def, item=null) {
    if(item?.kind==='template'||item?.rendered_action||def?.type==='template'){
      const snapshot=reviewActionPreview(item);
      const actions=def?.allow?.actions||[];
      const entities=def?.allow?.entities||[];
      const service=actions.join(', ')||snapshot?.action||'Unknown service';
      const target=entities.join(', ')||snapshot?.target.entity_id||'Unknown target';
      const boundaries=Object.entries(def?.data_constraints||{}).map(([name,rule])=>{
        if(!rule||typeof rule!=='object')return name;
        const extent=rule.min!==undefined&&rule.max!==undefined?`${pretty(rule.min)}–${pretty(rule.max)}`:rule.type||'configured';
        const count=rule.length!==undefined?`${pretty(rule.length)} × `:'';
        return `${name}: ${count}${extent}`;
      });
      return `Allowlisted service: ${service} · Target: ${target}${boundaries.length?` · ${boundaries.join(' · ')}`:''}`;
    }
    if(!def)return 'Policy unavailable';
    if(def.type==='number')return `${pretty(def.min)} – ${pretty(def.max)} · Δ ≤ ${pretty(def.max_delta)}`;
    if(def.type==='boolean')return 'On / Off';
    let out=`Length ${pretty(def.min_length,0)}–${pretty(def.max_length,255)}`;
    if(def.allowed_values?.length)out+=` · allowed: ${def.allowed_values.slice(0,5).join(', ')}${def.allowed_values.length>5?'…':''}`;
    if(def.pattern)out+=` · pattern: ${def.pattern}`;
    return out;
  }
  function reviewActionPreview(item) {
    // The persisted proposal carries a complete snapshot. Never infer a service
    // from an AI response or render unvalidated action text into this UI.
    const a=item?.rendered_action;
    if(!a||typeof a!=='object'||Array.isArray(a)||typeof a.action!=='string'||
       !a.action.trim()||typeof a.target?.entity_id!=='string'||!a.target.entity_id.trim()||
       !a.data||typeof a.data!=='object'||Array.isArray(a.data))return null;
    return {action:a.action,target:{entity_id:a.target.entity_id},data:a.data};
  }
  function reviewActionSummary(action, live, liveAttributes={}) {
    const box=elem('div','review-action-summary');
    const line=(label,value)=>{
      const row=elem('div','review-action-line');
      append(row,elem('span','review-action-label',label),elem('span','review-action-value',value));
      box.appendChild(row);
    };
    line('Action',action.action);
    line('Target',action.target.entity_id);
    const entries=Object.entries(action.data);
    if(entries.length){
      const data=elem('div','review-action-data');
      data.appendChild(elem('span','review-action-label','Data: '));
      entries.forEach(([name,value],i)=>{
        if(i)data.appendChild(elem('span','', ' · '));
        data.appendChild(elem('code','',`${name}: ${pretty(value)}`));
      });
      box.appendChild(data);
    }
    let liveText=live===undefined?'Unavailable':pretty(live);
    if(liveAttributes?.color_mode)liveText+=` · color mode: ${pretty(liveAttributes.color_mode)}`;
    if(Array.isArray(liveAttributes?.rgb_color))liveText+=` · current RGB: ${pretty(liveAttributes.rgb_color)}`;
    box.appendChild(elem('div','review-action-live',`Current target state: ${liveText} (informational)`));
    return box;
  }
  function reviewActionDetails(action) {
    const row=elem('tr','review-action-expand'),cell=elem('td');cell.colSpan=4;
    const details=elem('details','review-action-details'),summary=elem('summary','', 'View full resolved Home Assistant action');
    const text=JSON.stringify(action,null,2);
    append(details,summary,elem('pre','',text),copyButton(text,'Copy resolved action'));
    details.appendChild(elem('div','review-action-validation','This is the action recorded for review. EntityPilot revalidates it before execution; the target state may have changed since the proposal.'));
    cell.appendChild(details);row.appendChild(cell);return row;
  }
  function sameValue(a,b) {
    if(typeof b==='number'&&a!==''&&a!==null&&Number.isFinite(Number(a)))return Math.abs(Number(a)-b)<1e-5;
    if(typeof b==='boolean')return (a==='on')===b&&(a==='on'||a==='off');
    return String(a)===String(b);
  }
  class ReviewCard extends BaseCard {
    constructor(){super();this._proposalKey='';this._picks={};this._busy=false;}
    getCardSize(){return 5;}
    connectedCallback(){super.connectedCallback();if(!this._timer)this._timer=setInterval(()=>this._tick(),60000);}
    _hassRenderKey(){
      const {agent}=selectedAgent(this._hass,this._config);
      const changes=this._hass?.states?.[agent?.review_entity]?.attributes?.changes||[];
      return watchSelected(this._hass,this._config,[agent?.review_entity,
        agent?.entities?.response_debug,...changes.map(item=>item.entity_id)]);
    }
    _tick(){
      if(!this._clock)return;
      const {deadline,pending,expired}=this._clock;
      if(!deadline)return;
      const nowExpired=Date.parse(deadline)<=Date.now();
      if(pending&&nowExpired!==expired){this._render();return;}
      if(this._clock.node)this._clock.node.textContent=
        `${pending?'Proposal Expires':'Proposal Expired'}: ${displayTime(deadline,this._hass).absolute} (${displayTime(deadline,this._hass).relative})`;
    }
    disconnectedCallback(){if(this._timer)clearInterval(this._timer);this._timer=null;}
    _choose(parameter,choice) {this._picks[parameter]=this._picks[parameter]===choice?null:choice;this._render();}
    _all(choice,changes){for(const item of changes){if(choice==='approve'&&(item.kind==='template'||item.rendered_action)&&!reviewActionPreview(item))continue;this._picks[item.parameter]=choice;}this._render();}
    async _openLatestExecution(agentId) {
      // Fetch the durable, agent-scoped run index rather than guessing which
      // execution is the newest from the current approval state.
      if(this._historyBusy)return;
      this._historyBusy=true;this._error='';this._render();
      try {
        const response=await this._hass.callApi('GET',`entitypilot_openrouter/traces/${encodeURIComponent(agentId)}`);
        const traces=Array.isArray(response?.traces)?response.traces:[];
        // The repository returns runs newest-first; using an explicit run ID
        // also overrides any older selection retained in Execution History.
        const latest=traces[0]?.id||'';
        await navigateToAgent(this._hass,'run-history',agentId,latest);
      } catch(err) {
        this._error=`Could not open Execution History: ${String(err?.message||err)}`;
      } finally {this._historyBusy=false;if(this.isConnected)this._render();}
    }

    async _commit(id,proposal,changes) {
      const decisions=changes.map(item=>({parameter:item.parameter,decision:this._picks[item.parameter]}));
      if(decisions.some(row=>row.decision!=='approve'&&row.decision!=='reject'))return;
      const yes=decisions.filter(d=>d.decision==='approve').length;
      const no=decisions.length-yes;
      if(!await confirmWithHass(this,{title:'Confirm Approval Decisions',message:`Confirm decisions for ${changes.length} changes?\nApprove and submit: ${yes}\nReject without writing: ${no}\nChanges submitted to Home Assistant cannot automatically be rolled back.`,confirmLabel:'Confirm Decisions',dangerous:yes>0}))return;
      this._busy=true;this._error='';this._render();
      try {await this._hass.callService(DOMAIN,'decide',{
        config_entry_id:id,proposal_id:proposal,decisions
      });} catch(err) {this._error=String(err?.message||err);} finally {this._busy=false;this._render();}
    }
    _render() {
      if(!this.shadowRoot)return;
      const oldWrap=this.shadowRoot.querySelector?.('.table-wrap');
      const savedScrollLeft=oldWrap?.scrollLeft||0;
      const focused=this.shadowRoot.activeElement;
      const focusParameter=focused?.getAttribute?.('data-review-parameter');
      const focusChoice=focused?.getAttribute?.('data-review-choice');
      const {card,heading}=this._shell('Change Preview');
      this._clock=null;
      const {id,agent}=selectedAgent(this._hass,this._config);
      if(!agent){this._message(card,'Select an agent to review its proposed changes.');return;}
      const mode=agent.configuration?.action_policy?.mode||'unknown';
      const reviewEntity=agent.review_entity;
      const review=this._hass?.states?.[reviewEntity];
      const status=review?.state||'unavailable';
      const data=review?.attributes||{};
      const changes=Array.isArray(data.changes)?data.changes:[];
      const expiredByClock=Number.isFinite(Date.parse(data.expires_at||''))&&Date.parse(data.expires_at)<=Date.now();
      this._clock={deadline:data.expires_at,pending:false,expired:expiredByClock,node:null};
      const pending=mode==='agent'&&agent.configuration?.action_policy?.approval==='human'&&status==='pending'&&!!data.proposal_id&&changes.length>0&&!expiredByClock;
      const visualStatus=status==='pending'&&expiredByClock?'expired':status;
      this._clock.pending=status==='pending';
      const key=`${id}:${data.proposal_id||''}`;
      if(this._proposalKey!==key){this._proposalKey=key;this._picks={};this._error='';}
      const statusGroup=elem('div','state-label-row');
      append(statusGroup,elem('span','pill',`${changes.length} Change${changes.length===1?'':'s'}`),statusChip(visualStatus,'approval'));
      heading.appendChild(statusGroup);
      const approval=agent.configuration?.action_policy?.approval;
      card.appendChild(elem('div','notice',`Mode: ${policyLabel(mode)} · AI Decision: ${pretty(data.ai_decision,'Not Provided')} · ${mode==='ask'?'Read-Only Recommendation':approval==='human'?'Human Approval':'Automatic Execution'} · Outcome: ${humanStatus(visualStatus)}`));
      if(mode==='ask')card.appendChild(elem('div','notice','Ask provides information and recommendations only. No approval or execution can be initiated from this result.'));
      else if(approval==='none'&&!pending)card.appendChild(elem('div','notice','Agent automatically submits permitted, validated proposals only when the AI returns status=adjust.'));
      else if(pending)card.appendChild(elem('div','notice','Select a decision for each row. Nothing is submitted until Confirm Decisions.'));
      if(status==='invalid') invalidReviewDetails(card,this._hass,agent,{...data,status});
      if(!changes.length) {
        // Only display the reason attached to the current, accepted provider
        // response. The last successful response may belong to an older run,
        // so never use its cached value as a fallback on failure/interruption.
        const debug=this._hass?.states?.[agent.entities?.response_debug]?.attributes||{};
        const accepted=debug.validation_status==='accepted'&&debug.parsed_response&&typeof debug.parsed_response==='object';
        const answer=accepted?debug.parsed_response:null;
        const decision=typeof answer?.status==='string'?answer.status:null;
        const reason=typeof answer?.reason==='string'&&answer.reason.trim()?answer.reason.trim():null;
        const summary=status==='invalid'?'Rejected proposal — no validated changes are available for approval.':
          decision==='no_change'?'The AI decided that no changes are needed.':
          decision==='adjust'?'The AI requested an adjustment, but no changes were staged.':
          'No proposed changes are available for the selected assistant.';
        this._message(card,summary);
        if(reason){
          const section=elem('div','no-changes-reason');
          append(section,elem('span','reason-label','AI explanation · Latest accepted response'),
            elem('div','reason-value',reason));
          card.appendChild(section);
        }else if(status!=='invalid'){
          card.appendChild(elem('div','notice','No accepted AI explanation is available for the latest execution.'));
        }
        const link=button(this._historyBusy?'Opening Execution History…':'View Latest Execution →',
          'no-changes-link',()=>this._openLatestExecution(id),this._historyBusy);
        link.setAttribute('aria-label','Open latest execution history for selected agent');
        card.appendChild(link);
        this._renderError(card);return;
      }
      const includesTemplate=changes.some(item=>item.kind==='template'||item.rendered_action);
      card.appendChild(elem('div','comparison-explainer',includesTemplate
        ?'Direct changes show recorded, proposed and live values. Jinja actions display the fixed Home Assistant service, target and resolved parameters, with a full action preview. The current target state is informational; the backend revalidates the service, target, action data and approval before execution.'
        :'Recorded = value when the AI proposed the change. Proposed = AI target (not applied yet). Live = value in Home Assistant now. A dashed red Live border means the active value changed since the proposal; the backend revalidates it before writing.'));
      const wrap=elem('div','table-wrap proposal-desktop-table'),table=elem('table'),thead=elem('thead'),header=elem('tr');
      for(const title of ['Parameter / Reason',includesTemplate?'Proposed Action / Target State':'Recorded / Proposed / Live','Allowed Boundaries','Decision / Result'])header.appendChild(elem('th','',title));
      thead.appendChild(header);table.appendChild(thead);
      const body=elem('tbody'),stored=data.decisions||{},submitted=new Set(data.submitted||[]);
      for (const item of changes) {
        const tr=elem('tr');
        const p=elem('td');append(p,elem('div','cell-title',pretty(item.parameter)),elem('div','cell-detail',pretty(item.entity_id)),elem('div','cell-detail',pretty(item.reason)));
        const values=elem('td');
        const live=state(this._hass,item.entity_id);
        const templated=item.kind==='template'||Boolean(item.rendered_action);
        const action=templated?reviewActionPreview(item):null;
        const changed=!templated&&live!==undefined&&!sameValue(live,item.from);
        if(templated){
          p.appendChild(elem('div','cell-detail','Jinja action · Single reviewed service call'));
          if(action){
            values.appendChild(reviewActionSummary(action,live,this._hass?.states?.[item.entity_id]?.attributes));
          }else{
            values.appendChild(elem('div','review-action-missing','Resolved action is missing or malformed. Reject this proposal and run the agent again; approval is disabled.'));
          }
        }else{
          const comparison=elem('div','comparison');
          for(const [label,value,css] of [
            ['Recorded',pretty(item.from),'recorded'],
            ['Proposed',pretty(item.to),'proposed'],
            ['Live',live===undefined?'Unavailable':pretty(live),changed?'live-changed':'live']
          ]){
            const itemBox=elem('div',`comparison-item ${css}`);
            append(itemBox,elem('span','value-label',label),elem('span','value-data',value));
            comparison.appendChild(itemBox);
          }
          values.appendChild(comparison);
          if(changed)values.appendChild(elem('div','cell-detail warn','Live Value Differs From The Recorded Baseline. Approval May Be Blocked As Stale.'));
        }
        const def=agent.configuration?.action_policy?.actions?.[item.parameter];
        const limits=elem('td','',boundary(def,item));
        const decisionCell=elem('td');
        if(pending) {
          const buttons=elem('div','choices');
          const approve=button('✓',this._picks[item.parameter]==='approve'?'chosen-ok':'',()=>this._choose(item.parameter,'approve'),this._busy||(templated&&!action));
          const reject=button('✕',this._picks[item.parameter]==='reject'?'chosen-no':'negative-outline',()=>this._choose(item.parameter,'reject'),this._busy);
          for(const [control,choice] of [[approve,'approve'],[reject,'reject']]){
            control.setAttribute('data-review-parameter',item.parameter);
            control.setAttribute('data-review-choice',choice);
          }
          append(buttons,approve,reject);
          decisionCell.appendChild(buttons);
          decisionCell.appendChild(elem('div','cell-detail',({approve:'Approve',reject:'Reject'})[this._picks[item.parameter]]||'Undecided'));
        } else {
          let text='—';
          if(submitted.has(item.entity_id))text='Submitted';
          else if(stored[item.parameter]==='reject'||status==='rejected')text='Rejected';
          else if(stored[item.parameter]==='approve')text='Approved · Not Submitted';
          else if(status==='conflict')text='Blocked';
          else if(visualStatus==='expired')text='Expired';
          decisionCell.appendChild(elem('div','cell-title',text));
        }
        append(tr,p,values,limits,decisionCell);body.appendChild(tr);
        if(templated&&action)body.appendChild(reviewActionDetails(action));
      }
      table.appendChild(body);wrap.appendChild(table);card.appendChild(wrap);
      wrap.scrollLeft=savedScrollLeft;
      // Mirror review details in responsive cards, but keep one shared set of
      // decisions, one confirmation path and all server-side approval checks.
      const mobile=elem('div','proposal-mobile-cards');mobile.setAttribute('aria-label','Proposed changes');
      for(const item of changes){
        const itemCard=elem('section','proposal-mobile-card');
        append(itemCard,elem('div','mobile-review-heading',pretty(item.parameter)),
          elem('div','mobile-review-id',pretty(item.entity_id)));
        if(item.reason)itemCard.appendChild(elem('div','cell-detail',pretty(item.reason)));
        const valueSection=elem('div','mobile-review-section');
        valueSection.appendChild(elem('div','mobile-review-label',item.kind==='template'||item.rendered_action?'Proposed action / Target state':'Recorded / Proposed / Live'));
        const templated=item.kind==='template'||Boolean(item.rendered_action);
        const action=templated?reviewActionPreview(item):null;
        const live=state(this._hass,item.entity_id);
        if(templated){
          valueSection.appendChild(action?reviewActionSummary(action,live,this._hass?.states?.[item.entity_id]?.attributes):
            elem('div','review-action-missing','Resolved action is missing or malformed. Approval is disabled.'));
          if(action){
            const json=JSON.stringify(action,null,2);
            const detail=elem('details','review-action-details');
            append(detail,elem('summary','','View full resolved Home Assistant action'),elem('pre','',json),copyButton(json,'Copy resolved action'));
            valueSection.appendChild(detail);
          }
        }else{
          const comparison=elem('div','comparison');
          const changed=live!==undefined&&!sameValue(live,item.from);
          for(const [label,value,css] of [['Recorded',pretty(item.from),'recorded'],['Proposed',pretty(item.to),'proposed'],
            ['Live',live===undefined?'Unavailable':pretty(live),changed?'live-changed':'live']]){
            const line=elem('div',`comparison-item ${css}`);
            append(line,elem('span','value-label',label),elem('span','value-data',value));comparison.appendChild(line);
          }
          valueSection.appendChild(comparison);
          if(changed)valueSection.appendChild(elem('div','cell-detail warn','Live value differs from the recorded baseline. Approval may be blocked as stale.'));
        }
        itemCard.appendChild(valueSection);
        const limit=elem('div','mobile-review-section');
        append(limit,elem('div','mobile-review-label','Allowed boundaries'),
          elem('div','mobile-review-value',boundary(agent.configuration?.action_policy?.actions?.[item.parameter],item)));
        itemCard.appendChild(limit);
        const decisionSection=elem('div','mobile-review-section');
        decisionSection.appendChild(elem('div','mobile-review-label','Decision'));
        if(pending){
          const buttons=elem('div','choices');
          for(const [label,choice,css] of [
            ['✓ Approve','approve',this._picks[item.parameter]==='approve'?'chosen-ok':'positive'],
            ['✕ Decline','reject',this._picks[item.parameter]==='reject'?'chosen-no':'negative-outline']]){
            const control=button(label,css,()=>this._choose(item.parameter,choice),this._busy||(choice==='approve'&&templated&&!action));
            control.setAttribute('data-review-parameter',item.parameter);
            control.setAttribute('data-review-choice',choice);
            control.setAttribute('aria-pressed',this._picks[item.parameter]===choice?'true':'false');
            buttons.appendChild(control);
          }
          decisionSection.appendChild(buttons);
          decisionSection.appendChild(elem('div','cell-detail',({approve:'Approve',reject:'Decline'})[this._picks[item.parameter]]||'Undecided'));
        }else{
          const stored=data.decisions||{};
          const submitted=new Set(data.submitted||[]);
          const outcome=submitted.has(item.entity_id)?'Submitted':
            stored[item.parameter]==='reject'||status==='rejected'?'Declined':
            stored[item.parameter]==='approve'?'Approved · Not submitted':
            status==='conflict'?'Blocked':visualStatus==='expired'?'Expired':'—';
          decisionSection.appendChild(elem('div','mobile-review-value',outcome));
        }
        itemCard.appendChild(decisionSection);mobile.appendChild(itemCard);
      }
      card.appendChild(mobile);
      if(focusParameter&&focusChoice){
        const mobileVisible=typeof window.matchMedia==='function'&&window.matchMedia('(max-width:740px)').matches;
        const focusRoot=mobileVisible?mobile:wrap;
        const replacement=[...focusRoot.querySelectorAll('button[data-review-parameter]')].find(control=>
          control.getAttribute('data-review-parameter')===focusParameter&&
          control.getAttribute('data-review-choice')===focusChoice);
        replacement?.focus?.({preventScroll:true});
      }
      if(pending) {
        const yes=changes.filter(c=>this._picks[c.parameter]==='approve').length;
        const no=changes.filter(c=>this._picks[c.parameter]==='reject').length;
        const remaining=changes.length-yes-no;
        const footer=elem('div','footer');
        footer.appendChild(elem('span','muted',`${yes} Approved · ${no} Rejected · ${remaining} Undecided`));
        const bulk=elem('div','footer-actions');append(bulk,
          button('✓ Approve All','positive',()=>this._all('approve',changes),this._busy),
          button('✕ Reject All','negative-outline',()=>this._all('reject',changes),this._busy),
          button('Clear','',()=>{this._picks={};this._render();},this._busy));
        footer.appendChild(bulk);card.appendChild(footer);
        const confirmation=elem('div','confirm');
        confirmation.appendChild(elem('div','muted',remaining?'Choose an action for each remaining change.':`Ready: submit ${yes}, reject ${no}.`));
        confirmation.appendChild(button(this._busy?'Submitting…':'Confirm Decisions','primary',()=>this._commit(id,data.proposal_id,changes),remaining!==0||this._busy));
        card.appendChild(confirmation);
      }
      if(data.error && status!=='invalid')card.appendChild(elem('div','error',`Action error: ${data.error}`));
      if(data.expires_at&&(pending||visualStatus==='expired')){
        this._clock.node=elem('div','notice',`${pending?'Proposal Expires':'Proposal Expired'}: ${displayTime(data.expires_at,this._hass).absolute} (${displayTime(data.expires_at,this._hass).relative})`);
        card.appendChild(this._clock.node);
      }
      this._renderError(card);
    }
  }

  class AuditCard extends BaseCard {
    constructor(){super();this._auditOpen={};}
    getCardSize(){return 4;}
    _hassRenderKey(){
      const {agent}=selectedAgent(this._hass,this._config);
      return watchSelected(this._hass,this._config,Object.values(agent?.entities||{}));
    }
    _render() {
      if(!this.shadowRoot)return;
      const {card}=this._shell('Last Request Audit');
      const {agent}=selectedAgent(this._hass,this._config);
      if(!agent){this._message(card,'Select an agent to see its last request audit.');return;}
      const ids=agent.entities||{};
      const historyEntity=ids.history_records;
      const history=this._hass?.states?.[historyEntity];
      const attrs=history?.attributes||{};
      const costEntity=this._hass?.states?.[ids.request_cost];
      const cost=costEntity?.state;
      const knownCost=cost!==undefined && !['unknown','unavailable','none',''].includes(cost);
      const stats=elem('div','overview');
      append(stats,
        metric('Last Response Model',pretty(state(this._hass,ids.model))),
        metric('History Window',pretty(attrs.window?.expression)),
        metric('History Format',pretty(attrs.serialization_mode)),
        metric('Prompt Bytes',pretty(attrs.prompt_bytes)),
        metric('Recorder History Records',pretty(history?.state)),
        metric('Request Truncated',attrs.truncated?'Yes':'No'),
        metric('Input Tokens',pretty(state(this._hass,ids.input_tokens))),
        metric('Output Tokens',pretty(state(this._hass,ids.output_tokens))),
        metric('Last Request Cost (USD)',knownCost?`$${cost}`:'Not Reported',knownCost?'OpenRouter Usage Cost':'Provider Cost Unavailable'),
        metric('Generation ID',pretty(costEntity?.attributes?.generation_id)));
      card.appendChild(stats);
      const actions=elem('div','row');
      const raw=this._hass?.states?.[ids.response_debug]?.attributes?.raw_text;
      if(typeof raw==='string'){const group=elem('span','copy-group');group.appendChild(elem('span','small','Latest raw response'));group.appendChild(copyButton(raw,'Copy latest raw response'));actions.appendChild(group);}
      const generation=costEntity?.attributes?.generation_id;
      if(generation){const group=elem('span','copy-group');group.appendChild(elem('span','small',generation));group.appendChild(copyButton(generation,'Copy generation ID'));actions.appendChild(group);}
      if(actions.children.length)card.appendChild(actions);
      const extra=elem('div','audit-extras');
      const coverage=attrs.per_entity_records||{};
      if(Object.keys(coverage).length){
        const section=elem('details');
        section.open=!!this._auditOpen.coverage;
        section.addEventListener('toggle',()=>{this._auditOpen.coverage=section.open;});
        section.appendChild(elem('summary','','Recorder Coverage Per Entity'));
        for(const [entity,count] of Object.entries(coverage)){
          section.appendChild(elem('div','audit-line',`${entity}: ${count} Record(s)`));
        }
        extra.appendChild(section);
      } else extra.appendChild(elem('div','notice','No Recorder History Records Were Reported (Current-State-Only Agents May Have None).'));
      const captures=attrs.capture_files||{};
      if(captures.json||captures.prompt){
        const section=elem('details');
        section.open=!!this._auditOpen.captures;
        section.addEventListener('toggle',()=>{this._auditOpen.captures=section.open;});
        section.appendChild(elem('summary','','Captured Request Files'));
        if(captures.json)section.appendChild(elem('div','audit-line',`Captured Request JSON: ${captures.json}`));
        if(captures.prompt)section.appendChild(elem('div','audit-line',`Rendered Prompt: ${captures.prompt}`));
        extra.appendChild(section);
      }
      card.appendChild(extra);
    }
  }


  // Run trace card: historical request/response summaries fetched from the integration's
  // administrator-protected REST API. Original Recorder rows are not cached in the UI.
  // Administrator-only durable history. Index and full run payloads load on demand.
  // This card does not expose actions to approve or replay historical proposals.
  class TracesCard extends BaseCard {
    constructor(){
      super();this._traceAgent='';this._runs=[];this._selected='';
      this._fetchError='';this._fetching=false;this._requestSeq=0;
      this._openByRun={};this._reviewSignature='';this._detailByRun={};
      this._artifactByRun={};this._artifactErrors={};this._retentionDays=30;
      this._historyUi=null;
    }
    getCardSize(){return 9;}
    connectedCallback(){super.connectedCallback();this._load();
      if(!this._timer)this._timer=setInterval(()=>{
        // Poll archives for completed runs which did not produce an approval
        // state change. The list and selected detail remain mounted on refresh.
        if(this._hass?.callApi&&!this._fetching)void this._load();
        else this._render();
      },60000);
    }
    disconnectedCallback(){if(this._timer)clearInterval(this._timer);this._timer=null;this._requestSeq++;}
    set hass(value){
      // Frequent HA sensor updates must never replace expanded <details> nodes.
      this._hass=value;
      const id=selectedAgent(value,this._config).id;
      if(id!==this._traceAgent){
        this._reviewSignature='';this._selected='';this._detailByRun={};
        this._artifactByRun={};this._artifactErrors={};this._load();return;
      }
      const reviewEntity=selectedAgent(value,this._config).agent?.review_entity;
      const state=reviewEntity&&value?.states?.[reviewEntity];
      const signature=state?`${state.state}|${state.attributes?.proposal_id||''}|${state.attributes?.decided_at||''}`:'';
      if(signature!==this._reviewSignature){
        if(this._reviewSignature && signature)this._load(true);
        this._reviewSignature=signature;
      }
    }
    async _load(refresh=false){
      const id=selectedAgent(this._hass,this._config).id;
      if(!this._hass||!id){this._traceAgent='';this._runs=[];this._render();return;}
      const seq=++this._requestSeq;this._traceAgent=id;this._fetching=true;
      try{
        const response=await this._hass.callApi('GET',`entitypilot_openrouter/traces/${encodeURIComponent(id)}`);
        if(seq!==this._requestSeq||id!==this._traceAgent)return;
        this._runs=Array.isArray(response.traces)?response.traces:[];
        if(Number.isInteger(Number(response.retention_days)))this._retentionDays=Number(response.retention_days);
        this._fetchError='';
        const linked=linkedTarget();
        const requested=linked.agent===id&&linked.run?linked.run:'';
        this._missingLinkedRun=requested&&!this._runs.some(t=>t.id===requested)?requested:'';
        if(requested&&this._runs.some(t=>t.id===requested)&&!this._selected)this._selected=requested;
        if(!this._runs.some(t=>t.id===this._selected))this._selected=this._runs[0]?.id||'';
        if(refresh)delete this._detailByRun[this._selected];
        if(this._selected)await this._fetchDetail(this._selected,id);
      }catch(e){if(seq!==this._requestSeq)return;this._fetchError=String(e?.message||e);
        // Keep the last successful snapshot visible if a background poll fails.
      }
      finally{if(seq===this._requestSeq){this._fetching=false;this._render();}}
    }
    async _fetchDetail(runId,agentId){
      if(this._detailByRun[runId]||!runId)return;
      try{
        const data=await this._hass.callApi('GET',`entitypilot_openrouter/runs/${encodeURIComponent(agentId)}/${encodeURIComponent(runId)}`);
        if(agentId!==this._traceAgent)return;
        this._detailByRun[runId]=data?.run||null;
      }catch(e){
        // Legacy frontend mocks may have only the index endpoint. Show the available index details.
        this._detailByRun[runId]={_detail_error:String(e?.message||e)};
      }
    }
    async _select(runId){
      // Manual selection replaces the deep-linked run; never activate archived approvals.
      if(window.location?.search && window.history?.replaceState){
        const url=new URL(window.location.href);url.searchParams.delete('entitypilot_run');
        window.history.replaceState(null,'',url.pathname+url.search+url.hash);
      }
      this._missingLinkedRun='';this._selected=runId;
      // Selection is visual immediately; the list remains mounted while details load.
      this._markSelectedRow();
      const agentId=this._traceAgent;
      await this._fetchDetail(runId,agentId);
      if(this._selected===runId&&this._traceAgent===agentId)this._render();
    }
    async _fetchArtifact(runId,kind,pane){
      const key=`${runId}:${kind}`;
      if(Object.prototype.hasOwnProperty.call(this._artifactByRun,key)){
        const existing=this._artifactByRun[key];
        const target=pane?.querySelector?.('pre');
        const shown=existing===null?'Not available for this execution':JSON.stringify(existing,null,2);
        if(target)target.textContent=shown;
        if(pane&&existing!==null&&!pane._artifactCopyReady){
          pane.appendChild(copyButton(shown,`Copy archived ${kind}`));
          pane._artifactCopyReady=true;
        }
        return existing;
      }
      const target=pane?.querySelector?.('pre');
      if(target)target.textContent='Loading archived '+kind+'…';
      try{
        const data=await this._hass.callApi('GET',`entitypilot_openrouter/runs/${encodeURIComponent(this._traceAgent)}/${encodeURIComponent(runId)}/${kind}`);
        const payload=data?.payload??null;
        this._artifactByRun[key]=payload;
        const rendered=payload===null?'Not available for this execution':JSON.stringify(payload,null,2);
        if(target)target.textContent=rendered;
        if(pane&&payload!==null&&!pane._artifactCopyReady){
          pane.appendChild(copyButton(rendered,`Copy archived ${kind}`));
          pane._artifactCopyReady=true;
        }
        return payload;
      }catch(e){
        this._artifactErrors[key]=String(e?.message||e);
        if(target)target.textContent='Could not load '+kind+': '+this._artifactErrors[key];
        return null;
      }
    }
    async _exportRun(runId){
      const detail=this._detailByRun[runId];
      if(!detail||detail._detail_error)return;
      const request=await this._fetchArtifact(runId,'request',null);
      const response=await this._fetchArtifact(runId,'response',null);
      const http_attempts=await this._fetchArtifact(runId,'transport',null);
      const archive=JSON.stringify({run:detail,request_payload:request,response_payload:response,http_attempts},null,2);
      const blob=new Blob([archive],{type:'application/json'});
      const url=URL.createObjectURL(blob);
      try{
        const a=document.createElement('a');a.href=url;a.download=`entitypilot-run-${runId}.json`;
        document.body.appendChild(a);a.click();a.remove();
      }finally{URL.revokeObjectURL(url);}
    }
    _liveReview(){
      const agent=selectedAgent(this._hass,this._config).agent;
      return agent?.review_entity?this._hass?.states?.[agent.review_entity]:null;
    }
    _markSelectedRow(){
      const ui=this._historyUi;
      if(!ui||ui.agentId!==this._traceAgent)return;
      for(const [runId,row] of ui.rows){
        const selected=runId===this._selected;
        row.className='run-entry'+(selected?' selected':'');
        row.setAttribute('aria-pressed',selected?'true':'false');
      }
    }
    _ensureRunList(){
      const ui=this._historyUi;
      // Only rebuild list entries when the archive index actually changes.
      // A click updating the details must never replace the focused, scrolled list.
      const live=this._liveReview();
      const fingerprint=JSON.stringify(this._runs.map(r=>[
        r.id,r.started_at,r.status,r.review_outcome?.status,r.review_outcome?.decided_at,
        r.review_status,r.approval_expires_at,archivedReview(r,live).status,
      ]));
      if(ui.fingerprint===fingerprint){this._markSelectedRow();return;}
      const list=ui.list;
      const originalScroll=Number(list.scrollTop)||0;
      // On refresh, anchor the first visible run rather than its old pixel offset.
      // This keeps the viewport stable if a newer execution was inserted above it.
      let anchor=null;
      if(ui.rows.size&&typeof list.getBoundingClientRect==='function'){
        const viewport=list.getBoundingClientRect();
        for(const [runId,row] of ui.rows){
          if(typeof row.getBoundingClientRect!=='function')break;
          const bounds=row.getBoundingClientRect();
          if(bounds.bottom>viewport.top+1){anchor={runId,top:bounds.top-viewport.top};break;}
        }
      }
      const previouslyFocused=(this.shadowRoot.activeElement||null);
      const focusedId=[...ui.rows].find(([,row])=>row===previouslyFocused)?.[0];
      const rows=new Map();
      const buttons=this._runs.map((t,index)=>{
        const b=button('','run-entry',()=>this._select(t.id));
        b.setAttribute('data-run-id',t.id);
        b.appendChild(elem('span','bold',(index===0?'Latest · ':'')+displayTime(t.started_at,this._hass).absolute));
        if(t.mode)b.appendChild(elem('span','run-meta','Mode: '+policyLabel(t.mode)+(t.mode==='agent'?' · '+(t.approval_process==='human'?'Human Approval':'Automatic Execution'):'')));
        const labelLine=elem('span','state-label-row');
        const review=archivedReview(t,live);
        append(labelLine,statusChip(t.status),reviewChip(review));
        b.appendChild(labelLine);
        if(review.expiresAt && ['pending','expired','not_actionable','interrupted'].includes(review.status))
          b.appendChild(elem('span','run-approval-meta',
            (review.status==='expired'?'Expired · ':'Approval deadline · ')+displayTime(review.expiresAt,this._hass).absolute));
        rows.set(t.id,b);return b;
      });
      list.replaceChildren(...buttons);
      ui.rows=rows;ui.fingerprint=fingerprint;
      this._markSelectedRow();
      list.scrollTop=originalScroll;
      if(anchor&&rows.has(anchor.runId)&&typeof list.getBoundingClientRect==='function'){
        const newTop=rows.get(anchor.runId).getBoundingClientRect().top-list.getBoundingClientRect().top;
        list.scrollTop+=(newTop-anchor.top);
      }
      if(focusedId&&rows.has(focusedId))rows.get(focusedId).focus?.({preventScroll:true});
      // A newly linked run should be revealed inside the list, not via document scroll.
      const linked=linkedTarget();
      if(linked.agent===ui.agentId&&linked.run===this._selected&&!ui.revealedRun){
        ui.revealedRun=linked.run;
        const row=rows.get(linked.run);
        if(row&&typeof list.getBoundingClientRect==='function'){
          const viewport=list.getBoundingClientRect(),bounds=row.getBoundingClientRect();
          if(bounds.top<viewport.top)list.scrollTop+=bounds.top-viewport.top;
          else if(bounds.bottom>viewport.bottom)list.scrollTop+=bounds.bottom-viewport.bottom;
        }
      }
    }
    _render(){if(!this.shadowRoot)return;
      const id=selectedAgent(this._hass,this._config).id;
      if(!this._historyUi||this._historyUi.agentId!==id){
        const {card}=this._shell('Run History');
        const summary=elem('div','muted small');card.appendChild(summary);
        const error=elem('div','error');card.appendChild(error);
        const linkedNotice=elem('div','notice');card.appendChild(linkedNotice);
        const empty=elem('div','empty');card.appendChild(empty);
        const layout=elem('div','run-layout');
        const list=elem('div','run-list');list.setAttribute('aria-label','Previous AI executions');
        const detailPane=elem('div','run-details');
        append(layout,list,detailPane);card.appendChild(layout);
        this._historyUi={agentId:id,summary,error,linkedNotice,empty,layout,list,detailPane,
          rows:new Map(),fingerprint:null,revealedRun:''};
      }
      const ui=this._historyUi;
      ui.summary.textContent=`${this._runs.length} retained run(s) for this agent · ${this._retentionDays}-day retention · newest first · read-only archive`;
      ui.summary.hidden=!id||id!==this._traceAgent;
      ui.error.textContent=this._fetchError||'';ui.error.hidden=!this._fetchError;
      ui.linkedNotice.textContent=this._missingLinkedRun?'The linked execution is no longer retained. Showing the newest available run.':'';
      ui.linkedNotice.hidden=!this._missingLinkedRun;
      const msg=!id?'Select an agent above to inspect its previous executions.':
        id!==this._traceAgent?'Loading the selected agent’s runs…':
        !this._runs.length?(this._fetching?'Loading…':'No retained runs for this agent. Run an analysis to create a record.'):'',
        valid=!msg;
      ui.empty.textContent=msg;ui.empty.hidden=valid;
      ui.layout.hidden=!valid;
      if(!valid)return;
      this._ensureRunList();
      const details=elem('div','run-details');
      const trace=this._runs.find(t=>t.id===this._selected)||this._runs[0];
      const detail=this._detailByRun[trace.id]||{};
      const response=detail.response||{};
      const execution=detail.execution||{};
      const review=trace.review_outcome||null;
      const reviewInfo=archivedReview(trace,this._liveReview(),detail);
      const reviewStatus=reviewInfo.status;
      const detailKey=JSON.stringify([trace.id,trace.status,reviewStatus,review,
        trace.review_status,trace.approval_expires_at,trace.approval_created_at]);
      // Do not destroy expanded <details>, selection, horizontal scroll or focus
      // on every Home Assistant update. Only replace details if their data changed.
      if(ui.detailKey===detailKey && ui.detailObject===detail){
        if(ui.approvalTimingValue)ui.approvalTimingValue.textContent=reviewTimingLabel(reviewInfo,this._hass);
        return;
      }
      details.appendChild(elem('div','run-selected-label','Selected execution'));
      const reviewHeading=elem('div','run-review-heading');
      append(reviewHeading,statusChip(trace.status),reviewChip(reviewInfo));details.appendChild(reviewHeading);
      const stats=elem('div','run-stat-grid');stats.style.marginTop='13px';
      append(stats,
        metric('Started',displayTime(trace.started_at,this._hass).absolute),
        metric('Finished',displayTime(trace.finished_at,this._hass).absolute),
        metric('Retained until',displayTime(trace.expires_at,this._hass).absolute),
        metric('Model',valueWithCopy(trace.model,'Copy model',openRouterModel(trace.model))),
        metric('Mode at Execution',trace.mode?policyLabel(trace.mode):'Pre-v3 Run'),
        metric('Approval Process',trace.mode==='agent'?(trace.approval_process==='human'?'Human Approval':'No Approval'): 'Not Applicable'),
        metric('Review at Execution',humanStatus(trace.review_status)),
        metric('Current historical review state',reviewChip(reviewInfo)),
        metric('Approval created',displayTime(reviewInfo.createdAt,this._hass).absolute),
        metric('Approval deadline',displayTime(reviewInfo.expiresAt,this._hass).absolute),
        metric('Review decision time',displayTime(reviewInfo.decidedAt,this._hass).absolute),
        metric('History records',pretty(trace.diagnostics?.sent_records)),
        metric('Input tokens',pretty(trace.usage?.prompt_tokens)),
        metric('Output tokens',pretty(trace.usage?.completion_tokens)),
        metric('Prompt bytes',pretty(trace.diagnostics?.prompt_bytes)),
        metric('History format',pretty(trace.diagnostics?.serialization_mode)),
        metric('Request Cost (USD)',requestCost(trace.usage),trace.usage?.cost===undefined?'Provider cost unavailable':'OpenRouter reported cost for this execution'));
      const timingMetric=metric('Approval timing',reviewTimingLabel(reviewInfo,this._hass),
        reviewInfo.expiresAt?'Original proposal expiration · local time':'No approval deadline recorded');
      stats.appendChild(timingMetric);
      details.appendChild(stats);
      if(reviewInfo.note)details.appendChild(elem('div','run-review-note',reviewInfo.note));
      const runId=elem('div','row');runId.style.marginTop='12px';
      append(runId,elem('span','muted small','Run ID'),valueWithCopy(trace.id,'Copy run ID'));
      if(trace.generation_id)append(runId,elem('span','muted small','Generation ID'),valueWithCopy(trace.generation_id,'Copy generation ID'));
      details.appendChild(runId);
      if(detail.legacy_incomplete)details.appendChild(elem('div','notice','Migrated legacy trace: some original configuration or request fields were not previously saved and cannot be reconstructed.'));
      if(detail._detail_error)details.appendChild(elem('div','error',`Run detail unavailable: ${detail._detail_error}`));
      if(review?.submitted?.length)details.appendChild(elem('div','notice',`Submitted to Home Assistant: ${review.submitted.join(', ')}. Submission is not verification of the resulting state.`));
      if(review?.error)details.appendChild(elem('div','error',`Review error: ${review.error}`));
      if(trace.response_validation)details.appendChild(elem('div','notice',`Response validation: ${trace.response_validation}`));
      if(trace.response_validation_error)details.appendChild(elem('div','error',`Validation error: ${trace.response_validation_error}`));
      if(trace.error)details.appendChild(elem('div','error',`Execution error: ${trace.error}`));
      const addDetails=(label,data,copyLabel,artifact=null)=>{
        if((data===undefined||data===null||data==='')&&!artifact)return;
        const pane=elem('details');
        const saved=this._openByRun[trace.id]||{};
        pane.open=!!saved[label];
        pane.appendChild(elem('summary','',label));
        const raw=typeof data==='string'?data:data===null||data===undefined?'':JSON.stringify(data,null,2);
        const pre=elem('pre','',raw||((artifact)?'Expand to load complete '+artifact+'…':'—'));
        pane.appendChild(pre);
        if(artifact){
          const key=`${trace.id}:${artifact}`;
          if(Object.prototype.hasOwnProperty.call(this._artifactByRun,key)){
            const loaded=this._artifactByRun[key];
            pre.textContent=loaded===null?'Not available for this execution':JSON.stringify(loaded,null,2);
            if(loaded!==null){
              pane.appendChild(copyButton(JSON.stringify(loaded,null,2),`Copy archived ${artifact}`));
              pane._artifactCopyReady=true;
            }
          }
        }else pane.appendChild(copyButton(raw,copyLabel));
        pane.addEventListener('toggle',()=>{
          (this._openByRun[trace.id] ||= {})[label]=pane.open;
          if(pane.open&&artifact)this._fetchArtifact(trace.id,artifact,pane);
        });
        details.appendChild(pane);
        if(pane.open&&artifact&&!Object.prototype.hasOwnProperty.call(this._artifactByRun,`${trace.id}:${artifact}`))
          this._fetchArtifact(trace.id,artifact,pane);
      };
      addDetails('Configuration at execution',detail.configuration,'Copy configuration');
      addDetails('Effective request configuration',detail.request,'Copy request metadata');
      addDetails('Complete outgoing OpenRouter request',null,'Copy request','request');
      addDetails('Complete provider response',response.raw_text||trace.raw_response,'Copy provider response','response');
      addDetails('OpenRouter HTTP attempts (including errors)',null,'Copy HTTP attempts','transport');
      addDetails('Original AI response text',response.raw_text||trace.raw_response,'Copy raw AI response');
      addDetails('Parsed AI response',response.parsed,'Copy parsed response');
      addDetails('Response validation and execution',{
        execution,validation:response.validation,validation_error:response.validation_error,
        diagnostics:detail.diagnostics||trace.diagnostics,
      },'Copy execution diagnostics');
      addDetails('Approval lifecycle events',detail.events,'Copy approval events');
      addDetails('Original approval snapshot',detail.review_snapshot,'Copy original approval');
      addDetails('Provider usage',response.usage||trace.usage,'Copy provider usage');
      if(detail.schema_version&&!detail.legacy_incomplete)
        details.appendChild(button('↓ Export complete run as JSON','',()=>this._exportRun(trace.id)));
      details.appendChild(elem('div','notice','The original AI decision and subsequent approval events are separate. Pending approvals are never reactivated automatically after a restart. Historical views cannot apply changes.'));
      ui.detailPane.replaceChildren(...Array.from(details.children));
      ui.detailKey=detailKey;ui.detailObject=detail;
      ui.approvalTimingValue=timingMetric.children[1]||null;
    }
  }
  class PendingReviewsCard extends BaseCard {
    constructor(){super();this._lastSignature='';this._navigationError='';}
    getCardSize(){return 4;}
    connectedCallback(){super.connectedCallback();if(!this._timer)this._timer=setInterval(()=>this._tick(),60000);}
    _hassRenderKey(){return watchDirectoryReviews(this._hass,this._config);}
    _tick(){
      if(!this._deadlines?.length)return;
      if(this._deadlines.some(item=>item.deadline<=Date.now())){this._render();return;}
      for(const item of this._deadlines){
        const timing=approvalTiming(new Date(item.deadline).toISOString());
        item.node.classList.toggle('urgent-time',timing.urgent);
        item.node.textContent=timing.label;
      }
    }
    disconnectedCallback(){if(this._timer)clearInterval(this._timer);this._timer=null;}
    _render(){
      if(!this.shadowRoot)return;
      const previousScroll=this.shadowRoot.querySelector?.('.table-wrap')?.scrollLeft||0;
      this._deadlines=[];
      const {card,heading}=this._shell('Pending Reviews');card.classList.add('global-summary','pending-review-summary');
      const directory=this._hass?.states?.[this._config.directory_entity||DEFAULT_DIRECTORY]?.attributes;
      if(!directory?.assistants){this._message(card,'Loading the EntityPilot agent directory…');return;}
      const rows=[];
      for(const [id,agent] of Object.entries(directory.assistants)){
        const review=this._hass?.states?.[agent.review_entity];
        const attrs=review?.attributes||{};
        const manual=agent.configuration?.action_policy?.mode==='agent'&&agent.configuration?.action_policy?.approval==='human';
        if(review?.state!=='pending'||!manual||!attrs.proposal_id)continue;
        const deadline=Date.parse(attrs.expires_at||'');
        // No deadline or an elapsed deadline: do not advertise a stale proposal as actionable.
        if(!Number.isFinite(deadline)||deadline<=Date.now())continue;
        const changes=Array.isArray(attrs.changes)?attrs.changes:[];
        if(!changes.length)continue;
        rows.push({id,agent,deadline,count:changes.length,proposal_id:attrs.proposal_id});
      }
      rows.sort((a,b)=>a.deadline-b.deadline);
      heading.appendChild(elem('span','state-chip '+(rows.length?'pending':'live'),`${rows.length} pending`));
      if(!rows.length){this._message(card,'No approvals are currently awaiting an administrator decision.');return;}
      const wrap=elem('div','table-wrap pending-review-desktop'),table=elem('table'),thead=elem('thead'),header=elem('tr');
      const mobile=elem('div','pending-review-cards');mobile.setAttribute('aria-label','Pending approval proposals');
      for(const label of ['Agent','Changes','Deadline','Remaining','Action'])header.appendChild(elem('th','',label));
      thead.appendChild(header);table.appendChild(thead);
      const body=elem('tbody');
      for(const item of rows){
        const tr=elem('tr');
        const name=elem('td');append(name,elem('div','cell-title',item.agent.name),elem('div','cell-detail',`ID: ${item.id}`));
        const changes=elem('td','',item.count);
        const deadline=elem('td','',displayTime(new Date(item.deadline).toISOString(),this._hass).absolute);
        const timing=approvalTiming(new Date(item.deadline).toISOString());
        const countdown=elem('td',timing.urgent?'urgent-time':'',timing.label);
        this._deadlines.push({deadline:item.deadline,node:countdown});
        const action=elem('td');
        const link=elem('a','summary-link','Review');link.href=dashboardLink('console',item.id);
        link.addEventListener('click',async e=>{
          e?.preventDefault?.();this._navigationError='';
          try{await navigateToAgent(this._hass,'console',item.id);}catch(error){this._navigationError=String(error?.message||error);this._render();}
        });
        action.appendChild(link);append(tr,name,changes,deadline,countdown,action);body.appendChild(tr);
        // Independent mobile card: no flattened, horizontally overflowing table.
        const cardItem=elem('section','pending-review-card');
        const cardHead=elem('div','mobile-review-head');
        const identity=elem('div');append(identity,elem('div','cell-title',item.agent.name),
          elem('div','mobile-review-id',`ID: ${item.id}`));
        append(cardHead,identity,elem('span','state-chip pending',`${item.count} change${item.count===1?'':'s'}`));
        const details=elem('div','mobile-review-meta');
        const field=(label,value)=>{const box=elem('div','mobile-review-field');append(box,
          elem('span','mobile-review-label',label),value);details.appendChild(box);};
        field('Deadline',elem('span','mobile-review-value',displayTime(new Date(item.deadline).toISOString(),this._hass).absolute));
        const mobileCountdown=elem('span',`mobile-review-value ${timing.urgent?'urgent-time':''}`,timing.label);
        field('Time remaining',mobileCountdown);
        this._deadlines.push({deadline:item.deadline,node:mobileCountdown});
        const mobileLink=elem('a','mobile-review-action','Review proposal');
        mobileLink.href=link.href;
        mobileLink.addEventListener('click',async e=>{
          e?.preventDefault?.();this._navigationError='';
          try{await navigateToAgent(this._hass,'console',item.id);}catch(error){this._navigationError=String(error?.message||error);this._render();}
        });
        append(cardItem,cardHead,details,mobileLink);mobile.appendChild(cardItem);
      }
      table.appendChild(body);wrap.appendChild(table);card.appendChild(wrap);card.appendChild(mobile);
      wrap.scrollLeft=previousScroll;
      card.appendChild(elem('div','notice','Only live, unexpired manual approvals are shown. Select Review to open the current proposal.'));
      if(this._navigationError)card.appendChild(elem('div','error',this._navigationError));
    }
  }

  class LatestExecutionsCard extends BaseCard {
    constructor(){super();this._runs=[];this._refreshing=false;this._fetchError='';this._signature='';this._requestSeq=0;this._lastFetch=0;this._navigationError='';}
    getCardSize(){return 5;}
    connectedCallback(){super.connectedCallback();this._load();
      if(!this._timer)this._timer=setInterval(()=>{this._tick();this._load();},60000);
    }
    _tick(){
      for(const item of this._relativeCells||[])item.node.textContent=displayTime(item.value,this._hass).relative;
      // A deadline can pass with no state-change event; rebuild only when a
      // review actually transitions, never once per minute unconditionally.
      this._render();
    }
    disconnectedCallback(){if(this._timer)clearInterval(this._timer);this._timer=null;this._requestSeq++;}
    set hass(value){
      this._hass=value;
      const attrs=value?.states?.[this._config.directory_entity||DEFAULT_DIRECTORY]?.attributes;
      const agents=attrs?.assistants||{};
      const signature=Object.entries(agents).map(([id,agent])=>`${id}:${value?.states?.[agent.entities?.last_execution]?.state||''}`).sort().join('|');
      if(signature!==this._signature){this._signature=signature;void this._load();}
      // Approval transitions may affect the displayed review status, but other
      // entities must not trigger a full document layout change.
      this._render();
    }
    async _load(force=false){
      const directory=this._hass?.states?.[this._config.directory_entity||DEFAULT_DIRECTORY]?.attributes;
      if(!directory?.assistants||!this._hass?.callApi)return;
      if(this._refreshing)return;
      if(!force&&Date.now()-this._lastFetch<30000)return;
      const seq=++this._requestSeq;this._refreshing=true;this._render();
      try{
        const agents=Object.entries(directory.assistants);
        // Four concurrent administrator-authorized index requests at a time.
        const all=[];const failures=[];
        for(let i=0;i<agents.length;i+=4){
          const batch=await Promise.allSettled(agents.slice(i,i+4).map(async ([agentId,agent])=>{
            const data=await this._hass.callApi('GET',`entitypilot_openrouter/traces/${encodeURIComponent(agentId)}`);
            return (Array.isArray(data?.traces)?data.traces:[]).map(run=>({...run,agentId,agentName:agent.name}));
          }));
          for(const response of batch){if(response.status==='fulfilled')all.push(...response.value);else failures.push(String(response.reason?.message||response.reason));}
        }
        if(seq!==this._requestSeq)return;
        all.sort((a,b)=>(Date.parse(b.started_at)||0)-(Date.parse(a.started_at)||0));
        this._runs=all.slice(0,5);
        this._fetchError=failures.length?`${failures.length} agent archive(s) could not be loaded. Check administrator access and refresh.`:'';
        this._lastFetch=Date.now();
      }catch(e){if(seq===this._requestSeq)this._fetchError=String(e?.message||e);}
      finally{if(seq===this._requestSeq){this._refreshing=false;this._render();}}
    }
    _render(){
      if(!this.shadowRoot)return;
      const directory=this._hass?.states?.[this._config.directory_entity||DEFAULT_DIRECTORY]?.attributes;
      const snapshot=JSON.stringify([this._runs,this._fetchError,this._navigationError,
        this._runs.map(run=>{
          const live=run.agentId?this._hass?.states?.[directory?.assistants?.[run.agentId]?.review_entity]:null;
          return archivedReview(run,live).status;
        })]);
      if(this._viewSnapshot===snapshot&&this._refreshButton){
        this._refreshButton.textContent=this._refreshing?'Refreshing…':'↻ Refresh';
        this._refreshButton.disabled=!!this._refreshing;
        return;
      }
      this._viewSnapshot=snapshot;
      const previousScroll=this.shadowRoot.querySelector?.('.table-wrap')?.scrollLeft||0;
      const {card,heading}=this._shell('Last Executions');card.classList.add('global-summary');
      this._refreshButton=button(this._refreshing?'Refreshing…':'↻ Refresh','',()=>this._load(true),this._refreshing);
      heading.appendChild(this._refreshButton);
      this._relativeCells=[];
      if(this._fetchError)card.appendChild(elem('div','error',this._fetchError));
      if(!this._runs.length){this._message(card,this._refreshing?'Loading retained executions…':'No executions are available in the retained archives.');return;}
      const wrap=elem('div','table-wrap'),table=elem('table'),thead=elem('thead'),header=elem('tr');
      for(const label of ['Agent','Execution','Status','Review','Input / Output','Cost (USD)','Details'])header.appendChild(elem('th','',label));
      thead.appendChild(header);table.appendChild(thead);
      const body=elem('tbody');
      for(const run of this._runs){
        const tr=elem('tr');
        const agent=elem('td','cell-title',run.agentName);
        const when=elem('td');
        const relative=elem('div','cell-detail',displayTime(run.started_at,this._hass).relative);
        this._relativeCells.push({node:relative,value:run.started_at});
        append(when,elem('div','',displayTime(run.started_at,this._hass).absolute),relative);
        const status=elem('td');status.appendChild(statusChip(run.status));
        const live=run.agentId?this._hass?.states?.[directory?.assistants?.[run.agentId]?.review_entity]:null;
        const review=elem('td');review.appendChild(reviewChip(archivedReview(run,live)));
        const tokens=elem('td','',`${pretty(run.usage?.prompt_tokens)} / ${pretty(run.usage?.completion_tokens)}`);
        const cost=elem('td','',requestCost(run.usage));
        const action=elem('td');const link=elem('a','summary-link','Open');link.href=dashboardLink('run-history',run.agentId,run.id);
        link.addEventListener('click',async e=>{
          e?.preventDefault?.();this._navigationError='';
          try{await navigateToAgent(this._hass,'run-history',run.agentId,run.id);}catch(error){this._navigationError=String(error?.message||error);this._render();}
        });
        action.appendChild(link);append(tr,agent,when,status,review,tokens,cost,action);body.appendChild(tr);
      }
      table.appendChild(body);wrap.appendChild(table);card.appendChild(wrap);
      wrap.scrollLeft=previousScroll;
      card.appendChild(elem('div','notice','Five newest retained executions across all agents. Costs are provider-reported per run; unavailable values are not estimated.'));
      if(this._navigationError)card.appendChild(elem('div','error',this._navigationError));
    }
  }
  // Branded image assets are served locally through Home Assistant /local/entitypilot/.
  // No third-party image requests, animation or operational-card backgrounds.
  class BannerCard extends BaseCard {
    getCardSize(){return this._config.variant==='compact'?2:4;}
    set hass(hass){this._hass=hass;} // static art: independent of all HA state changes
    _render(){
      if(!this.shadowRoot)return;
      const variant=['overview','about','console','history'].includes(this._config.variant)
        ?this._config.variant:'overview';
      if(this._renderedVariant===variant&&this.shadowRoot?.firstChild)return;
      this._renderedVariant=variant;
      const compact=variant==='console'||variant==='history';
      const network=variant==='about'||variant==='history';
      const style=elem('style');style.textContent=CSS;
      const banner=elem('section','brand-banner '+(network?'network':'flow')+(compact?' compact':''));
      banner.setAttribute('aria-label','EntityPilot for OpenRouter');
      const content=elem('div','brand-copy');
      content.appendChild(elem('div','brand-eyebrow',
        compact?'EntityPilot · Control Center':'Community Home Assistant integration'));
      content.appendChild(elem('h2','',
        variant==='overview'?'EntityPilot for OpenRouter':
        variant==='about'?'Intelligence you control':
        variant==='console'?'Agent Console':'Execution History'));
      if(!compact){
        content.appendChild(elem('p','',variant==='overview'
          ?'Analyze intelligently. Review confidently. Automate responsibly.'
          :'OpenRouter-assisted insights, validated actions and transparent execution history.'));
        const links=elem('div','row');
        for(const [label,url] of [
          ['Source on GitHub',REPO_URL],
          ['Documentation',helpHref('main','overview')]]){
          const link=elem('a','',label);link.href=url;link.target='_blank';link.rel='noopener noreferrer';
          links.appendChild(link);
        }
        content.appendChild(links);
      }
      banner.appendChild(content);
      const card=elem('ha-card','brand-card');card.appendChild(banner);
      this.shadowRoot.replaceChildren(style,card);
    }
  }
  for(const [tag,constructor] of [
    ['entitypilot-controls-card',ControlsCard],
    ['entitypilot-overview-card',OverviewCard],
    ['entitypilot-review-card',ReviewCard],
    ['entitypilot-audit-card',AuditCard],
    ['entitypilot-traces-card',TracesCard],
    ['entitypilot-pending-reviews-card',PendingReviewsCard],
    ['entitypilot-latest-executions-card',LatestExecutionsCard],
    ['entitypilot-banner-card',BannerCard],
  ]) {
    if(!customElements.get(tag))customElements.define(tag,constructor);
  }
})();
