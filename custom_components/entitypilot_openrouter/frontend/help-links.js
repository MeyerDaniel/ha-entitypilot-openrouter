// Canonical EntityPilot documentation destinations; static, never model-supplied.
export const REPO_URL = "https://github.com/MeyerDaniel/ha-entitypilot-openrouter";
export const WIKI_BASE = REPO_URL + '/wiki';
export const HELP_LINKS = {
  "main": {
    "overview": {
      "page": "Home",
      "label": "User guide"
    },
    "console": {
      "page": "Operations",
      "fragment": "agent-console",
      "label": "Running agents"
    },
    "evaluation": {
      "page": "Operations",
      "fragment": "agent-evaluation",
      "label": "Evaluating agents"
    },
    "accounts": {
      "page": "Getting-Started",
      "fragment": "account-health",
      "label": "Managing OpenRouter accounts"
    },
    "studio": {
      "page": "Home",
      "fragment": "configuration-guide",
      "label": "Configuration guide"
    },
    "about": {
      "page": "Home",
      "fragment": "what-is-entitypilot",
      "label": "About EntityPilot"
    },
    "run-history": {
      "page": "Operations",
      "fragment": "execution-history",
      "label": "Understanding execution history"
    }
  },
  "studio": {
    "basics": {
      "page": "Getting-Started",
      "fragment": "create-agent",
      "label": "Create and configure an agent"
    },
    "prompt": {
      "page": "Prompt",
      "label": "Define your prompt"
    },
    "entities": {
      "page": "Context",
      "label": "Define your context"
    },
    "schema": {
      "page": "Response-Schema",
      "label": "Define the expected response"
    },
    "policy": {
      "page": "Action-Policy",
      "label": "Define your action policy"
    },
    "generation": {
      "page": "Model-Selection",
      "label": "Choose an AI model"
    },
    "settings": {
      "page": "Operations",
      "fragment": "operational-settings",
      "label": "Configure operational settings"
    },
    "advanced": {
      "page": "Examples",
      "fragment": "complete-json",
      "label": "Review complete JSON"
    },
    "compare": {
      "page": "Getting-Started",
      "fragment": "create-agent",
      "label": "Review and activate configuration"
    }
  },
  "fields": {
    "reference_resolver": {
      "page": "Prompt",
      "fragment": "reference-resolver",
      "label": "Reference resolver"
    },
    "recorder_time_range": {
      "page": "Context",
      "fragment": "recorder-time-range",
      "label": "Shared Recorder Time Range"
    },
    "approval_process": {
      "page": "Action-Policy",
      "fragment": "approval-process",
      "label": "Approval process"
    },
    "proposal_expiry": {
      "page": "Action-Policy",
      "fragment": "proposal-expiry",
      "label": "Proposal expiration"
    },
    "api_key": {
      "page": "Getting-Started",
      "fragment": "api-key",
      "label": "Obtain an OpenRouter API key"
    },
    "configuration_examples": {
      "page": "Examples",
      "fragment": "configuration-examples",
      "label": "Configuration examples"
    },
    "privacy": {
      "page": "Privacy-and-Security",
      "label": "Privacy and security"
    }
  }
};
export function helpTarget(section,key) {
  return HELP_LINKS[section]?.[key] || HELP_LINKS.main.overview;
}
export function helpHref(section,key) {
  const entry=helpTarget(section,key);
  return WIKI_BASE + (entry.page==='Home' ? '/Home' : '/'+entry.page) + (entry.fragment ? '#'+ entry.fragment : '');
}
export function helpLinkHTML(section,key,caption) {
  const entry=helpTarget(section,key);
  // Caption is an internal static string; no user or model data is used here.
  return `<a class="ep-help-link" href="${helpHref(section,key)}" target="_blank" rel="noopener noreferrer" title="${entry.label} (opens GitHub Wiki in a new tab)" aria-label="${entry.label} (opens in a new tab)"><ha-icon icon="mdi:help-circle-outline" aria-hidden="true"></ha-icon><span>${caption||'Help'}</span></a>`;
}
export const HELP_CSS = `
.ep-help-link{display:inline-flex;align-items:center;gap:5px;color:var(--primary-color);font-size:13px;font-weight:600;text-decoration:none;white-space:nowrap;}
.ep-help-link ha-icon{--mdc-icon-size:18px;}
.ep-help-link:hover{text-decoration:underline;}
.ep-help-link:focus-visible{outline:2px solid var(--primary-color);outline-offset:3px;border-radius:3px;}
`;
