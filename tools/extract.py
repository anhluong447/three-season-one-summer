import json
import os
import re
import sys

sys.stdout.reconfigure(encoding='utf-8')

def extract():
    html_path = 'Three Seasons_ One Summer.html'
    print(f"Reading {html_path}...")
    with open(html_path, 'r', encoding='utf-8') as f:
        content = f.read()

    lines = content.splitlines(keepends=True)

    # 1. Extract window.TS_DATA
    prefix = 'window.TS_DATA = '
    ts_data_line = None
    ts_data_idx = -1
    for idx, line in enumerate(lines):
        if line.startswith(prefix):
            ts_data_line = line.strip()
            ts_data_idx = idx
            break

    if not ts_data_line:
        raise ValueError("Could not find window.TS_DATA")

    json_str = ts_data_line[len(prefix):-1] if ts_data_line.endswith(';') else ts_data_line[len(prefix):]
    ts_data = json.loads(json_str)

    print(f"Extracting {len(ts_data)} JSON documents from window.TS_DATA into data/ ...")
    for file_key, data in ts_data.items():
        out_path = os.path.join('data', file_key)
        os.makedirs(os.path.dirname(out_path), exist_ok=True)
        with open(out_path, 'w', encoding='utf-8') as f:
            json.dump(data, f, ensure_ascii=False, indent=2)

    # 2. Extract script blocks
    # Each script block has <script> followed by /* path/to/file.js */
    script_regex = re.compile(r'<script>\s*\n/\*\s*([a-zA-Z0-9_\-\./]+)\s*\*/(.*?)</script>', re.DOTALL)
    
    matches = list(script_regex.finditer(content))
    print(f"Found {len(matches)} named script blocks.")

    module_list = []
    for m in matches:
        mod_path = m.group(1).strip()
        mod_body = m.group(2)
        if mod_path == 'data.bundle.js':
            continue
        print(f"  Extracting {mod_path} ({len(mod_body.splitlines())} lines)...")
        os.makedirs(os.path.dirname(mod_path), exist_ok=True)
        with open(mod_path, 'w', encoding='utf-8') as f:
            # write module body (stripping leading/trailing newline if desired, or keeping as is)
            f.write(mod_body.strip('\n') + '\n')
        module_list.append(mod_path)

    # Save manifest of module order
    os.makedirs('tools', exist_ok=True)
    with open('tools/modules.json', 'w', encoding='utf-8') as f:
        json.dump(module_list, f, indent=2)

    print("\nExtraction complete!")
    print(f"JSON data files extracted: {len(ts_data)}")
    print(f"JS modules extracted: {len(module_list)}")

if __name__ == '__main__':
    extract()
