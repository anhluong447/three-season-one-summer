// tools/build.js
const fs = require('fs');
const path = require('path');

function walk(dir) {
    let results = [];
    const list = fs.readdirSync(dir);
    list.forEach(file => {
        const full = path.join(dir, file);
        const stat = fs.statSync(full);
        if (stat && stat.isDirectory()) {
            results = results.concat(walk(full));
        } else if (file.endsWith('.json')) {
            results.push(full);
        }
    });
    return results;
}

/**
 * Assemble the single-file distribution without touching the disk.
 * Exported so the Phase A extraction check (tools/migration/extract-legacy.mjs)
 * can prove that a shipped HTML artifact really is this exact source build.
 */
function composeHtml() {
    const header = fs.readFileSync('tools/header.html', 'utf8');
    const footer = fs.readFileSync('tools/footer.html', 'utf8');

    // Bundled embedded art assets
    let artScript = '';
    if (fs.existsSync('js/game/EmbeddedArt.js')) {
        const artCode = fs.readFileSync('js/game/EmbeddedArt.js', 'utf8');
        artScript = `<script>\n${artCode.trim()}\n</script>\n`;
    }

    const tsData = {};
    const dataFiles = walk('data');
    dataFiles.forEach(file => {
        const rel = path.relative('data', file).replace(/\\/g, '/');
        tsData[rel] = JSON.parse(fs.readFileSync(file, 'utf8'));
    });

    const jsonStr = JSON.stringify(tsData);
    const dataScript = `<script>\n/* data.bundle.js */\nwindow.TS_DATA = ${jsonStr};\n</script>\n`;

    const modules = JSON.parse(fs.readFileSync('tools/modules.json', 'utf8'));
    let hasCore = false;
    let hasGame = false;
    const moduleScripts = [];

    modules.forEach(mod => {
        if (mod.startsWith('js/core/') && !hasCore) {
            moduleScripts.push('<!-- core (DOM-free) -->\n');
            hasCore = true;
        } else if ((mod.startsWith('js/game/') || mod.startsWith('vendor/')) && !hasGame) {
            moduleScripts.push('<!-- game (browser) -->\n');
            hasGame = true;
        }
        const code = fs.readFileSync(mod, 'utf8');
        moduleScripts.push(`<script>\n/* ${mod} */\n${code.trim()}\n</script>\n`);
    });

    const html = header + artScript + dataScript + moduleScripts.join('') + footer;
    return { html, stats: { header, footer, artScript, dataScript, dataFileCount: Object.keys(tsData).length, modules } };
}

function build(target = 'Three_Seasons_One_Summer.html') {
    console.log(`Building ${target}...`);
    const { html, stats } = composeHtml();
    console.log(`Bundled ${stats.dataFileCount} JSON data files.`);
    console.log(`Bundled ${stats.modules.length} JS modules.`);

    fs.writeFileSync(target, html, 'utf8');
    // Also sync to legacy naming for tests
    fs.writeFileSync('Three Seasons_ One Summer.html', html, 'utf8');
    console.log(`Build complete: ${target} (${html.length} bytes)`);
}

module.exports = { composeHtml, build };

if (require.main === module) {
    build(process.argv[2] || 'Three_Seasons_One_Summer.html');
}
