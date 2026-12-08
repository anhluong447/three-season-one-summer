import json
import os
import sys

sys.stdout.reconfigure(encoding='utf-8')

def build(target_html='Three Seasons_ One Summer.html'):
    print(f"Building {target_html}...")

    # 1. Read header and footer template
    template_header_path = 'tools/header.html'
    template_footer_path = 'tools/footer.html'
    
    if not os.path.exists(template_header_path):
        # Extract from original html
        with open('Three Seasons_ One Summer.html.pre_overhaul_bak', 'r', encoding='utf-8') as f:
            full = f.read()
        split_idx = full.find('<script>\n/* data.bundle.js */')
        header = full[:split_idx]
        with open(template_header_path, 'w', encoding='utf-8') as f:
            f.write(header)

    if not os.path.exists(template_footer_path):
        footer = '</body>\n</html>\n'
        with open(template_footer_path, 'w', encoding='utf-8') as f:
            f.write(footer)

    with open(template_header_path, 'r', encoding='utf-8') as f:
        header = f.read()
    with open(template_footer_path, 'r', encoding='utf-8') as f:
        footer = f.read()

    # 2. Bundle data/ into TS_DATA
    ts_data = {}
    data_dir = 'data'
    for root, dirs, files in os.walk(data_dir):
        for file in files:
            if file.endswith('.json'):
                full_p = os.path.join(root, file)
                rel_p = os.path.relpath(full_p, data_dir).replace('\\', '/')
                with open(full_p, 'r', encoding='utf-8') as f:
                    ts_data[rel_p] = json.load(f)

    print(f"Bundled {len(ts_data)} JSON data files.")
    json_str = json.dumps(ts_data, ensure_ascii=False, separators=(',', ':'))
    data_bundle_script = f"<script>\n/* data.bundle.js */\nwindow.TS_DATA = {json_str};\n</script>\n"

    # 3. Read modules
    with open('tools/modules.json', 'r', encoding='utf-8') as f:
        modules = json.load(f)

    module_scripts = []
    has_core_comment = False
    has_game_comment = False

    for mod in modules:
        if mod.startswith('js/core/') and not has_core_comment:
            module_scripts.append("<!-- core (DOM-free) -->\n")
            has_core_comment = True
        elif (mod.startswith('js/game/') or mod.startswith('vendor/')) and not has_game_comment:
            module_scripts.append("<!-- game (browser) -->\n")
            has_game_comment = True

        with open(mod, 'r', encoding='utf-8') as f:
            code = f.read()
        module_scripts.append(f"<script>\n/* {mod} */\n{code.strip()}\n</script>\n")

    print(f"Bundled {len(modules)} JS modules.")

    # 4. Assemble
    full_html = header + data_bundle_script + "".join(module_scripts) + footer

    with open(target_html, 'w', encoding='utf-8') as f:
        f.write(full_html)

    print(f"Build complete: {target_html} ({len(full_html)} bytes, {len(full_html.splitlines())} lines)")

if __name__ == '__main__':
    target = sys.argv[1] if len(sys.argv) > 1 else 'Three Seasons_ One Summer.html'
    build(target)
