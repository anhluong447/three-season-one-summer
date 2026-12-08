const fs = require('fs');

console.log('=== Transforming City from Bookshelf Maze to Realistic Modern Promenade ===');

const city = JSON.parse(fs.readFileSync('data/maps/city.json', 'utf8'));

city.rows = [
  "bbbbbbbbbbbbbbbbbbbbbbbbbb",
  "bbbbbbbbbbbbbbbbbbbbbbbbbb",
  "bbbbbbbbbbbbbbbbdbbbbbbbbb",
  "vvvvvvvvvvvvvvvvppvvvvvvvv",
  "pppppppppppppppppppppppppp",
  "pppphFFFFhpppppppppphFFFFp",
  "ppplpppppppppplppppppppplp",
  "ppptppppppppptppppppppptpp",
  "pppppppppppppppppppppppppp",
  "pppppppppppppppppppppppppp",
  "pppppppppppppppppppppppppp",
  "ppnppTnnpppppppnppTnnppppn",
  "ppplpppppppppplppppppppplp",
  "pppphFFFFhpppppppppphFFFFp",
  "pppppppppppppppppppppppppp",
  "vvvvvvvvvppppvvvvvvvvvvvvv",
  "bbbbbbbbbppppbbbbbbbbbbbbb",
  "bbbbbbbbbppppbbbbbbbbbbbbb",
  "bbbbbbbbbppppbbbbbbbbbbbbb",
  "bbbbbbbbbppppbbbbbbbbbbbbb"
];

city.transitions = [
  { x: 0, y: 4, w: 1, h: 4, to: 'square', spawn: 'from_city' },
  { x: 0, y: 8, w: 1, h: 6, to: 'arcade', spawn: 'from_city' },
  { x: 9, y: 19, w: 4, h: 1, to: 'arcade', spawn: 'from_city' },
  { x: 16, y: 2, w: 2, h: 1, to: 'cafe', spawn: 'from_city' }
];

city.spawns = {
  from_square: [1, 5],
  from_arcade: [1, 10],
  from_cafe: [16, 3],
  default: [2, 8]
};

city.hotspots = [
  {
    id: 'sign_square',
    _k: 'city.sign_square',
    x: 3,
    y: 5,
    w: 1,
    h: 1,
    label: 'Biển chỉ đường: Quảng trường thị trấn (<- Hướng Tây Bắc)'
  },
  {
    id: 'sign_arcade',
    _k: 'city.sign_arcade',
    x: 3,
    y: 9,
    w: 1,
    h: 1,
    label: 'Biển chỉ đường: Khu trò chơi Arcade & Phố ẩm thực (<- Hướng Tây)'
  },
  {
    id: 'sign_cafe',
    _k: 'city.sign_cafe',
    x: 15,
    y: 4,
    w: 1,
    h: 1,
    label: 'Biển hiệu: Quán cà phê ven biển Seaside Cafe (Cửa vào ->)'
  },
  {
    id: 'vending_machine',
    _k: 'city.vending_machine',
    x: 14,
    y: 4,
    w: 1,
    h: 1,
    label: 'Máy bán nước tự động: Trà xanh ướp lạnh & Cà phê lon Boss'
  }
];

fs.writeFileSync('data/maps/city.json', JSON.stringify(city, null, 2), 'utf8');
console.log('  -> Updated data/maps/city.json with realistic architecture & zero bookshelves!');

// Decor update
const decor = JSON.parse(fs.readFileSync('data/decor.json', 'utf8'));
decor.city = [
  { m: 'vending', x: 14.5, y: 3.7 },
  { m: 'vending', x: 20.5, y: 3.7 },
  { m: 'mailbox', x: 6.5, y: 3.7 },
  { m: 'planter', x: 12.5, y: 3.7 },
  { m: 'planter', x: 18.5, y: 3.7 },
  { m: 'bin', x: 15.5, y: 6.7 },
  { m: 'bin', x: 8.5, y: 12.7 }
];
fs.writeFileSync('data/decor.json', JSON.stringify(decor, null, 2), 'utf8');
console.log('  -> Added modern street decor to city in data/decor.json');
