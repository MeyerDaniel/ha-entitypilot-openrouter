"""Offline release validation. This is not an installation or migration script."""
import json,re
from runpy import run_path
from string import Formatter
from pathlib import Path
from urllib.parse import unquote
root=Path(__file__).resolve().parent.parent
docs=root/'docs/wiki'
component=root/'custom_components/entitypilot_openrouter'
manifest=json.loads((component/'manifest.json').read_text())
registry=json.loads((docs/'help-links.json').read_text())
assert manifest['version']=='3.3.15'
assert manifest['domain']=='entitypilot_openrouter'
assert registry['base_url']==manifest['documentation']
assert not (component/'policy_migration.py').exists()
assert 'async_migrate_entry' not in (component/'__init__.py').read_text()
# Native Home Assistant flow translations place errors at the section level,
# never inside individual steps. Include all literal errors returned by the flow.
import ast
flow_tree=ast.parse((component/'config_flow.py').read_text())
flow_errors={
 node.value.value for node in ast.walk(flow_tree)
 if isinstance(node,ast.Assign)
 and isinstance(node.value,ast.Constant) and isinstance(node.value.value,str)
 and any(isinstance(t,ast.Subscript) and isinstance(t.value,ast.Name)
         and t.value.id=='errors' for t in node.targets)
}|{'no_models'}
translations=json.loads((component/'translations/en.json').read_text())
for section in ('config','options'):
 data=translations[section]
 assert flow_errors <= data['error'].keys(),(section,flow_errors-data['error'].keys())
 assert all('error' not in step for step in data['step'].values()),section
 assert all(isinstance(data['error'][key],str) and data['error'][key].strip()
            for key in flow_errors),section
assert {'already_configured','invalid_studio_configuration'} <= translations['config']['abort'].keys()
# Check all translation strings, not just the first failure reported by
# hassfest. Native dialogs must receive link destinations from form placeholders.
url_pattern = re.compile(r"(?:[a-z][a-z0-9+.-]*://|www\.)", re.IGNORECASE)
key_pattern = re.compile(r"[a-z0-9]+(?:[_-][a-z0-9]+)*")
help_links = run_path(str(component/'help_links.py'))
assert help_links['WIKI_BASE_URL'] == registry['base_url']
flow_pages = help_links['FLOW_HELP_PAGES']
flow_placeholders = help_links['flow_description_placeholders']

def check_translation_values(value, path):
 if isinstance(value, dict):
  for key, child in value.items():
   assert key_pattern.fullmatch(key), (path, key)
   check_translation_values(child, f'{path}.{key}')
 else:
  assert isinstance(value, str), (path, value)
  assert value == value.strip(), (path, 'surrounding whitespace')
  assert not url_pattern.search(value), (path, 'embedded URL')
  assert not re.search(r'<[^>]+>', value), (path, 'HTML')
  assert not re.search(r"'\{\w+\}'", value), (path, 'quoted placeholder')
  assert all(name.isidentifier() and not spec and not conversion
             for _, name, spec, conversion in Formatter().parse(value)
             if name is not None), (path, 'invalid placeholder')

for translation_file in sorted((component/'translations').glob('*.json')):
 data = json.loads(translation_file.read_text())
 check_translation_values(data, translation_file.name)
 for section in ('config', 'options'):
  steps = data[section]['step']
  expected = set(flow_pages) - ({'connection'} if section == 'config' else set())
  assert expected <= steps.keys(), (section, expected - steps.keys())
  for step_id in expected:
   description = steps[step_id]['description']
   supplied = flow_placeholders(step_id)
   used = {name for _, name, _, _ in Formatter().parse(description)
           if name is not None}
   assert used == supplied.keys(), (section, step_id, used, supplied.keys())
   assert f"]({{help_url}})" in description, (section, step_id)
   page_name, _, fragment = flow_pages[step_id].partition('#')
   page = docs/(page_name+'.md')
   assert page.exists(), (step_id, page)
   if fragment:
    assert f'<a name="{fragment}"></a>' in page.read_text(), (step_id, fragment)
   for key in supplied:
    assert supplied[key] in description.format(**supplied), (step_id, key)
# Every actual native form is covered, including error-only model forms.
form_steps = {node.args[0].value for node in ast.walk(flow_tree)
              if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)
              and node.func.attr == '_form' and node.args
              and isinstance(node.args[0], ast.Constant)}
assert form_steps == set(flow_pages) - {'connection'}, form_steps
# All direct first-party actions must use the selected Node-24-compatible major.
for workflow in (root/'.github/workflows').glob('*.yaml'):
 for action, version in re.findall(r'uses:\s+actions/(checkout|setup-python|setup-node)@([^\s]+)', workflow.read_text()):
  assert version == 'v7', (workflow.name, action, version)

assert 'CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)' in (component/'__init__.py').read_text()
pages=list(docs.glob('*.md'))
assert len(pages)==11
count=0
for scope in ('main','studio','fields'):
 for key,item in registry[scope].items():
  page=docs/(item['page']+'.md')
  assert page.exists(),item
  if item.get('fragment'):
   assert f'<a name="{item["fragment"]}"></a>' in page.read_text(),item
  count+=1
js=(component/'frontend/help-links.js').read_text()
routes=json.loads(js.split('export const HELP_LINKS = ',1)[1].split(';\nexport function',1)[0])
assert routes=={k:registry[k] for k in ('main','studio','fields')}
assert set(registry['main'])=={'overview','console','run-history','evaluation','accounts','studio','about'}
assert set(registry['studio'])=={'basics','prompt','entities','schema','policy','generation','settings','advanced','compare'}
for page in pages:
 s=page.read_text()
 for link in re.findall(r'\]\(([^()\n]+)\)|src="([^"]+)"',s):
  link=next(x for x in link if x)
  if '://' in link or link.startswith('#'): continue
  path=unquote(link.split('#',1)[0])
  assert (page.parent/path).exists(),(page,path)
  if '#' in link:
   anchor=link.split('#',1)[1]
   assert f'<a name="{anchor}">' in (page.parent/path).read_text(),(page,anchor)
for p in docs.glob('examples/**/*.json'):
 json.loads(p.read_text())
print(f'PASS: {len(pages)} wiki chapters, {count} contextual targets, {len(list((docs/"assets").iterdir()))} assets, example JSON, manifest, config-entry schema, flow translations, placeholder destinations, CI action versions and legacy migration absence')
