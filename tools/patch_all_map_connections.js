const fs = require('fs');

console.log('=== Patching Map Connections, Layouts, and Signposts ===');

// 1. BEACH.JSON
const beach = JSON.parse(fs.readFileSync('data/maps/beach.json', 'utf8'));
// Pave continuous road at x=23..24 for rows 11..15
const bRows = beach.rows;
bRows[11] = bRows[11].slice(0, 23) + 'pp';
bRows[12] = bRows[12].slice(0, 22) + 'ppp';
bRows[13] = bRows[13].slice(0, 23) + 'pp';
bRows[14] = bRows[14].slice(0, 23) + 'pp';
bRows[15] = bRows[15].slice(0, 23) + 'pp';
beach.rows = bRows;
beach.transitions = [
  { x: 24, y: 8, w: 1, h: 3, to: 'square', spawn: 'from_beach' },
  { x: 24, y: 13, w: 1, h: 3, to: 'riverside', spawn: 'from_beach' }
];
beach.hotspots = beach.hotspots || [];
if (!beach.hotspots.find(h => h.id === 'sign_riverside')) {
  beach.hotspots.push({
    id: 'sign_riverside',
    _k: 'beach.sign_riverside',
    x: 22,
    y: 10,
    w: 1,
    h: 1,
    label: 'Biển chỉ đường: Bờ sông ngắm hoa & Đền Shinto (Đi theo con đường ven biển về hướng Nam v)'
  });
}
fs.writeFileSync('data/maps/beach.json', JSON.stringify(beach, null, 2), 'utf8');
console.log('  -> Patched beach.json');

// 2. SQUARE.JSON
const square = JSON.parse(fs.readFileSync('data/maps/square.json', 'utf8'));
const sqRows = square.rows;
// Pave Northeast avenue (rows 4..7, cols 21..24)
sqRows[4] = sqRows[4].slice(0, 21) + 'pppp';
sqRows[5] = sqRows[5].slice(0, 21) + 'pppp';
sqRows[6] = sqRows[6].slice(0, 21) + 'pppp';
sqRows[7] = sqRows[7].slice(0, 21) + 'pppp';
// Pave Southwest avenue (rows 11..15, cols 0..3)
sqRows[11] = 'pppp' + sqRows[11].slice(4);
sqRows[12] = 'pppp' + sqRows[12].slice(4);
sqRows[13] = 'pppp' + sqRows[13].slice(4);
sqRows[14] = 'pppp' + sqRows[14].slice(4);
sqRows[15] = 'pppp' + sqRows[15].slice(4);
square.rows = sqRows;
square.transitions = [
  { x: 0, y: 8, w: 1, h: 3, to: 'beach', spawn: 'from_square' },
  { x: 24, y: 8, w: 1, h: 3, to: 'arcade', spawn: 'from_square' },
  { x: 11, y: 0, w: 3, h: 1, to: 'hotel', spawn: 'from_square' },
  { x: 11, y: 17, w: 3, h: 1, to: 'library', spawn: 'from_square' },
  { x: 20, y: 4, w: 1, h: 1, to: 'home', spawn: 'from_square' },
  { x: 24, y: 4, w: 1, h: 4, to: 'city', spawn: 'from_square' },
  { x: 0, y: 13, w: 1, h: 3, to: 'riverside', spawn: 'from_square' }
];
square.spawns.from_city = [23, 5];
square.spawns.from_riverside = [1, 14];
square.hotspots = square.hotspots || [];
if (!square.hotspots.find(h => h.id === 'sign_city')) {
  square.hotspots.push({
    id: 'sign_city',
    _k: 'square.sign_city',
    x: 20,
    y: 7,
    w: 1,
    h: 1,
    label: 'Biển chỉ đường: Phố thương mại sầm uất & Quán cà phê ven biển (Đi về hướng Đông Bắc ->)'
  });
}
if (!square.hotspots.find(h => h.id === 'sign_riverside')) {
  square.hotspots.push({
    id: 'sign_riverside',
    _k: 'square.sign_riverside',
    x: 4,
    y: 11,
    w: 1,
    h: 1,
    label: 'Biển chỉ đường: Bờ sông ngắm hoa & Đền thờ cổ Shinto (Đi về hướng Tây Nam <-)'
  });
}
fs.writeFileSync('data/maps/square.json', JSON.stringify(square, null, 2), 'utf8');
console.log('  -> Patched square.json');

// 3. ARCADE.JSON
const arcade = JSON.parse(fs.readFileSync('data/maps/arcade.json', 'utf8'));
const arRows = arcade.rows;
for (let y = 7; y <= 10; y++) {
  arRows[y] = arRows[y].slice(0, 24) + 'p';
}
arcade.rows = arRows;
arcade.transitions = [
  { x: 0, y: 8, w: 1, h: 3, to: 'square', spawn: 'from_arcade' },
  { x: 24, y: 7, w: 1, h: 4, to: 'city', spawn: 'from_arcade' },
  { x: 10, y: 0, w: 3, h: 1, to: 'city', spawn: 'from_arcade' }
];
arcade.spawns.from_city = [23, 9];
arcade.hotspots = arcade.hotspots || [];
if (!arcade.hotspots.find(h => h.id === 'sign_city')) {
  arcade.hotspots.push({
    id: 'sign_city',
    _k: 'arcade.sign_city',
    x: 22,
    y: 6,
    w: 1,
    h: 1,
    label: 'Biển chỉ đường: Đại lộ Phố Thương Mại sầm uất (Đi thẳng về hướng Đông ->)'
  });
}
fs.writeFileSync('data/maps/arcade.json', JSON.stringify(arcade, null, 2), 'utf8');
console.log('  -> Patched arcade.json');

// 4. CITY.JSON
const city = JSON.parse(fs.readFileSync('data/maps/city.json', 'utf8'));
city.transitions = [
  { x: 0, y: 4, w: 1, h: 4, to: 'square', spawn: 'from_city' },
  { x: 0, y: 8, w: 1, h: 6, to: 'arcade', spawn: 'from_city' },
  { x: 9, y: 19, w: 4, h: 1, to: 'arcade', spawn: 'from_city' },
  { x: 16, y: 2, w: 2, h: 1, to: 'cafe', spawn: 'from_city' }
];
city.spawns.from_square = [1, 5];
city.spawns.from_arcade = [1, 10];
city.spawns.from_cafe = [17, 3];
city.spawns.default = [2, 10];
city.hotspots = city.hotspots || [];
if (!city.hotspots.find(h => h.id === 'sign_square')) {
  city.hotspots.push({
    id: 'sign_square',
    _k: 'city.sign_square',
    x: 3,
    y: 5,
    w: 1,
    h: 1,
    label: 'Biển chỉ đường: Quảng trường thị trấn (<- Hướng Tây Bắc)'
  });
}
if (!city.hotspots.find(h => h.id === 'sign_arcade')) {
  city.hotspots.push({
    id: 'sign_arcade',
    _k: 'city.sign_arcade',
    x: 3,
    y: 9,
    w: 1,
    h: 1,
    label: 'Biển chỉ đường: Khu trò chơi Arcade & Phố ẩm thực (<- Hướng Tây)'
  });
}
if (!city.hotspots.find(h => h.id === 'sign_cafe')) {
  city.hotspots.push({
    id: 'sign_cafe',
    _k: 'city.sign_cafe',
    x: 15,
    y: 4,
    w: 1,
    h: 1,
    label: 'Biển hiệu: Quán cà phê ven biển Seaside Cafe (Cửa vào ->)'
  });
}
fs.writeFileSync('data/maps/city.json', JSON.stringify(city, null, 2), 'utf8');
console.log('  -> Patched city.json');

// 5. RIVERSIDE.JSON
const riverside = JSON.parse(fs.readFileSync('data/maps/riverside.json', 'utf8'));
riverside.transitions = [
  { x: 0, y: 7, w: 1, h: 2, to: 'beach', spawn: 'from_riverside' },
  { x: 25, y: 7, w: 1, h: 2, to: 'square', spawn: 'from_riverside' },
  { x: 11, y: 0, w: 4, h: 1, to: 'shrine', spawn: 'from_riverside' }
];
riverside.spawns.from_square = [24, 7];
riverside.spawns.from_beach = [1, 7];
riverside.spawns.from_shrine = [12, 2];
riverside.spawns.default = [12, 7];
riverside.hotspots = riverside.hotspots || [];
if (!riverside.hotspots.find(h => h.id === 'sign_square')) {
  riverside.hotspots.push({
    id: 'sign_square',
    _k: 'riverside.sign_square',
    x: 23,
    y: 6,
    w: 1,
    h: 1,
    label: 'Biển chỉ đường: Quảng trường thị trấn (Hướng Đông ->)'
  });
}
if (!riverside.hotspots.find(h => h.id === 'sign_beach')) {
  riverside.hotspots.push({
    id: 'sign_beach',
    _k: 'riverside.sign_beach',
    x: 2,
    y: 6,
    w: 1,
    h: 1,
    label: 'Biển chỉ đường: Bãi biển hoàng hôn (Hướng Tây <-)'
  });
}
if (!riverside.hotspots.find(h => h.id === 'sign_shrine')) {
  riverside.hotspots.push({
    id: 'sign_shrine',
    _k: 'riverside.sign_shrine',
    x: 10,
    y: 2,
    w: 1,
    h: 1,
    label: 'Cổng Torii: Lối lên Đền thờ cổ Shinto trên đồi (Hướng Bắc ^)'
  });
}
fs.writeFileSync('data/maps/riverside.json', JSON.stringify(riverside, null, 2), 'utf8');
console.log('  -> Patched riverside.json');

// 6. SHRINE.JSON
const shrine = JSON.parse(fs.readFileSync('data/maps/shrine.json', 'utf8'));
const shRows = shrine.rows;
shRows[21] = shRows[21].slice(0, 7) + 'pppppppp' + shRows[21].slice(15);
shrine.rows = shRows;
shrine.transitions = [
  { x: 7, y: 21, w: 8, h: 1, to: 'riverside', spawn: 'from_shrine' }
];
shrine.spawns.from_riverside = [11, 20];
shrine.spawns.default = [12, 18];
shrine.hotspots = shrine.hotspots || [];
if (!shrine.hotspots.find(h => h.id === 'sign_riverside')) {
  shrine.hotspots.push({
    id: 'sign_riverside',
    _k: 'shrine.sign_riverside',
    x: 12,
    y: 19,
    w: 1,
    h: 1,
    label: 'Cổng đền: Lối xuống Bờ sông & Thị trấn (Hướng Nam v)'
  });
}
fs.writeFileSync('data/maps/shrine.json', JSON.stringify(shrine, null, 2), 'utf8');
console.log('  -> Patched shrine.json');

// 7. CAFE.JSON
const cafe = JSON.parse(fs.readFileSync('data/maps/cafe.json', 'utf8'));
cafe.transitions = [
  { x: 8, y: 13, w: 2, h: 1, to: 'city', spawn: 'from_cafe' }
];
cafe.spawns.from_city = [8, 12];
cafe.spawns.default = [9, 11];
cafe.hotspots = cafe.hotspots || [];
if (!cafe.hotspots.find(h => h.id === 'exit_door')) {
  cafe.hotspots.push({
    id: 'exit_door',
    _k: 'cafe.exit_door',
    x: 8,
    y: 12,
    w: 1,
    h: 1,
    label: 'Cửa ra: Trở về Phố thương mại sầm uất (Bước ra cửa)'
  });
}
fs.writeFileSync('data/maps/cafe.json', JSON.stringify(cafe, null, 2), 'utf8');
console.log('  -> Patched cafe.json');

console.log('All map connections, roads, and signposts patched successfully!');
