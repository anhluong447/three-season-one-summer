const fs = require('fs');

// 1. Create cafe.json
const cafeMap = {
  "id": "cafe",
  "name": "Seaside Café",
  "bgm": "bgm_town",
  "indoor": true,
  "rows": [
    "bbbbbbbbbbbbbbbbbb",
    "bffffffffffffffffb",
    "bfccccccccccccccfb",
    "bffffffffffffffffb",
    "bfTnnffTnnffTnnffb",
    "bffffffffffffffffb",
    "bfTnnffTnnffTnnffb",
    "bffffffffffffffffb",
    "bffffffffffffffffb",
    "bfnppnffnppnffnffb",
    "bffffffffffffffffb",
    "bffffffffffffffffb",
    "bffffffffffffffffb",
    "bbbbbbbbdbbbbbbbbb"
  ],
  "spawns": {
    "default": [9, 11],
    "from_city": [9, 12]
  },
  "anchors": {
    "counter": [9, 2],
    "table": [4, 4]
  },
  "transitions": [
    {
      "x": 8,
      "y": 13,
      "w": 3,
      "h": 1,
      "to": "city",
      "spawn": "from_cafe"
    }
  ],
  "hotspots": [
    {
      "x": 9,
      "y": 2,
      "w": 2,
      "h": 1,
      "id": "order_coffee",
      "label": "Espresso Bar",
      "icon": "drink",
      "text": "Mùi cà phê rang xay thơm nồng lan tỏa khắp quán. Lan đứng sau quầy mỉm cười chào bạn."
    },
    {
      "x": 14,
      "y": 4,
      "w": 2,
      "h": 1,
      "id": "relax_view",
      "label": "Ocean View Table",
      "icon": "look",
      "text": "Bàn cạnh cửa sổ kính lớn nhìn thẳng ra đại dương xanh ngắt lấp lánh nắng hè."
    },
    {
      "x": 3,
      "y": 4,
      "w": 2,
      "h": 1,
      "id": "read_magazine",
      "label": "Bookshelf",
      "icon": "book",
      "text": "Kệ sách nhỏ với các tạp chí du lịch mùa hè và tiểu thuyết của Yuki."
    }
  ],
  "ambient": []
};
fs.writeFileSync('data/maps/cafe.json', JSON.stringify(cafeMap, null, 2), 'utf8');
console.log('Created data/maps/cafe.json');

// 2. Create shrine.json
const shrineMap = {
  "id": "shrine",
  "name": "Hilltop Shrine",
  "bgm": "bgm_town",
  "indoor": false,
  "rows": [
    "tttttttttttttttttttttttt",
    "ttggggbbbbbbbbbbbbggtttt",
    "ttggggbbffffffffbbggtttt",
    "ttggggbbffccccffbbggtttt",
    "ttggggbbbbdbbbbbbbggtttt",
    "ttggggggpppppgggggggtttt",
    "ttglggpppoppppplggggtttt",
    "ttgggggpppppppggggggtttt",
    "ttgggggpppppppggggggtttt",
    "ttglgggppppppgglggggtttt",
    "ttgggggpppppppggggggtttt",
    "ttgggggpppppppggggggtttt",
    "ttglgggpppppppgglgggtttt",
    "ttggggggpppppgggggggtttt",
    "ttggggggpppppgggggggtttt",
    "ttglggggpppppggglgggtttt",
    "ttggggggpppppgggggggtttt",
    "ttggggggpppppgggggggtttt",
    "ttggggggpppppgggggggtttt",
    "ttggggggpppppgggggggtttt",
    "ttggggggpppppgggggggtttt",
    "tttttttpppppfttttttttttt"
  ],
  "spawns": {
    "default": [12, 18],
    "from_riverside": [12, 19]
  },
  "anchors": {
    "shrine": [12, 4],
    "overlook": [4, 18]
  },
  "transitions": [
    {
      "x": 10,
      "y": 21,
      "w": 4,
      "h": 1,
      "to": "riverside",
      "spawn": "from_shrine"
    }
  ],
  "hotspots": [
    {
      "x": 12,
      "y": 4,
      "w": 2,
      "h": 1,
      "id": "pray",
      "label": "Shrine Altar",
      "icon": "pray",
      "text": "Điện thờ cổ kính dưới bóng râm của rặng anh đào. Tiếng chuông gió leng keng thanh tịnh."
    },
    {
      "x": 16,
      "y": 6,
      "w": 1,
      "h": 1,
      "id": "fortune",
      "label": "Fortune Box",
      "icon": "star",
      "text": "Hộp quẻ may mắn Omikuji. Bạn rút được quẻ 'Đại Cát' cho chuyện tình cảm mùa hè này!"
    },
    {
      "x": 4,
      "y": 18,
      "w": 2,
      "h": 1,
      "id": "scenic_overlook",
      "label": "Coastal Overlook",
      "icon": "look",
      "text": "Từ đỉnh đồi nhìn xuống, toàn bộ thị trấn Shiomi và vịnh biển trải dài đẹp như một bức tranh."
    }
  ],
  "ambient": []
};
fs.writeFileSync('data/maps/shrine.json', JSON.stringify(shrineMap, null, 2), 'utf8');
console.log('Created data/maps/shrine.json');

// 3. Create city.json
const cityMap = {
  "id": "city",
  "name": "Downtown Promenade",
  "bgm": "bgm_arcade",
  "indoor": false,
  "rows": [
    "kkkkkkkkkkkkkkkkkkkkkkkkkk",
    "kkkkkkkkkkkkkkkkkkkkkkkkkk",
    "kkkkkkkkkkkkkkkkdbkkkkkkkk",
    "kkkkkkkkkkkkkkkkppkkkkkkkk",
    "pppppppppppppppppppppppppp",
    "pppppppppppppppppppppppppp",
    "ppplppppplppppplppppplpppp",
    "pppppppppppppppppppppppppp",
    "pppppppppppppppppppppppppp",
    "pppppppppppppppppppppppppp",
    "pppppppppppppppppppppppppp",
    "pppppppppppppppppppppppppp",
    "pppppppppppppppppppppppppp",
    "ppplppppplppppplppppplpppp",
    "pppppppppppppppppppppppppp",
    "pppppppppppppppppppppppppp",
    "kkkkkkkkkppppkkkkkkkkkkkkk",
    "kkkkkkkkkppppkkkkkkkkkkkkk",
    "kkkkkkkkkppppkkkkkkkkkkkkk",
    "kkkkkkkkkppppkkkkkkkkkkkkk"
  ],
  "spawns": {
    "default": [2, 10],
    "from_square": [1, 10],
    "from_arcade": [11, 17],
    "from_cafe": [17, 4]
  },
  "anchors": {
    "crosswalk": [12, 10]
  },
  "transitions": [
    {
      "x": 0,
      "y": 8,
      "w": 1,
      "h": 5,
      "to": "square",
      "spawn": "from_city"
    },
    {
      "x": 9,
      "y": 19,
      "w": 4,
      "h": 1,
      "to": "arcade",
      "spawn": "from_city"
    },
    {
      "x": 16,
      "y": 2,
      "w": 2,
      "h": 1,
      "to": "cafe",
      "spawn": "from_city"
    }
  ],
  "hotspots": [
    {
      "x": 6,
      "y": 6,
      "w": 2,
      "h": 1,
      "id": "buy_drink",
      "label": "Vending Machine",
      "icon": "drink",
      "text": "Máy bán nước tự động phát sáng rực rỡ với đủ loại trà lúa mạch và nước đào ướp lạnh."
    },
    {
      "x": 14,
      "y": 3,
      "w": 2,
      "h": 1,
      "id": "window_shopping",
      "label": "Boutique Display",
      "icon": "star",
      "text": "Tủ kính trưng bày các bộ váy mùa hè phong cách tiểu thư mà Rin rất yêu thích."
    },
    {
      "x": 4,
      "y": 14,
      "w": 2,
      "h": 1,
      "id": "bus_sign",
      "label": "Bus Stop",
      "icon": "sign",
      "text": "Trạm xe buýt trung tâm nối liền khu phố thương mại với các ngõ ngách trong thị trấn."
    }
  ],
  "ambient": []
};
fs.writeFileSync('data/maps/city.json', JSON.stringify(cityMap, null, 2), 'utf8');
console.log('Created data/maps/city.json');

// 4. Create riverside.json
const riversideMap = {
  "id": "riverside",
  "name": "Willow Riverbank",
  "bgm": "bgm_town",
  "indoor": false,
  "rows": [
    "tttttttttttppppttttttttttt",
    "ttgggggggggppppgggggggggtt",
    "tggggggggggppppggggggggggt",
    "tggggggggggppppggggggggggt",
    "tggggglggggppppggglggggggt",
    "tggggggggggppppggggggggggt",
    "tggggggggggppppggggggggggt",
    "pppppppppppppppppppppppppp",
    "pppppppppppppppppppppppppp",
    "wwwwwwwwwwwwwwwwwwwwwwwwww",
    "wwwwwwwwwwwwwwwwwwwwwwwwww",
    "wwwwwwwwwwwwwwwwwwwwwwwwww",
    "pppppppppppppppppppppppppp",
    "pppppppppppppppppppppppppp",
    "tggggggggggppppggggggggggt",
    "tggggglggggppppggglggggggt",
    "tggggggggggppppggggggggggt",
    "tggggggggggppppggggggggggt",
    "ttgggggggggppppgggggggggtt",
    "tttttttttttppppttttttttttt"
  ],
  "spawns": {
    "default": [12, 7],
    "from_square": [23, 7],
    "from_beach": [1, 7],
    "from_shrine": [12, 2]
  },
  "anchors": {
    "bridge": [12, 10],
    "pier": [18, 12]
  },
  "transitions": [
    {
      "x": 0,
      "y": 7,
      "w": 1,
      "h": 3,
      "to": "beach",
      "spawn": "from_riverside"
    },
    {
      "x": 25,
      "y": 7,
      "w": 1,
      "h": 3,
      "to": "square",
      "spawn": "from_riverside"
    },
    {
      "x": 10,
      "y": 0,
      "w": 4,
      "h": 1,
      "to": "shrine",
      "spawn": "from_riverside"
    }
  ],
  "hotspots": [
    {
      "x": 18,
      "y": 12,
      "w": 2,
      "h": 1,
      "id": "fish_river",
      "label": "Fishing Pier",
      "icon": "fish",
      "text": "Bến gỗ câu cá yên tĩnh ven sông. Mặt nước lăn tăn phản chiếu bầu trời mùa hè."
    },
    {
      "x": 6,
      "y": 6,
      "w": 2,
      "h": 1,
      "id": "relax_willow",
      "label": "Willow Bench",
      "icon": "bench",
      "text": "Băng ghế dưới bóng rủ mát rượi của hàng liễu. Làn gió từ mặt sông thổi qua mát lạnh."
    },
    {
      "x": 12,
      "y": 8,
      "w": 2,
      "h": 1,
      "id": "view_river",
      "label": "Stone Bridge",
      "icon": "look",
      "text": "Đứng giữa cầu nhìn dòng sông êm đềm xuôi dòng đổ ra biển lớn."
    }
  ],
  "ambient": []
};
fs.writeFileSync('data/maps/riverside.json', JSON.stringify(riversideMap, null, 2), 'utf8');
console.log('Created data/maps/riverside.json');

// 5. Update square.json with city and riverside transitions
const square = JSON.parse(fs.readFileSync('data/maps/square.json', 'utf8'));
// Add spawns
square.spawns.from_city = [23, 9];
square.spawns.from_riverside = [1, 9];

// Replace or append transitions
// Keep beach, arcade, hotel, library, home, and add city, riverside
const existingTo = new Set(square.transitions.map(t => t.to));
if (!existingTo.has('city')) {
  square.transitions.push({
    "x": 24,
    "y": 4,
    "w": 1,
    "h": 3,
    "to": "city",
    "spawn": "from_square"
  });
}
if (!existingTo.has('riverside')) {
  square.transitions.push({
    "x": 0,
    "y": 13,
    "w": 1,
    "h": 3,
    "to": "riverside",
    "spawn": "from_square"
  });
}
// Update rows so path exists at (24, 4-6) and (0, 13-15)
for (let y = 4; y <= 6; y++) {
  const rowArr = square.rows[y].split('');
  rowArr[24] = 'p';
  square.rows[y] = rowArr.join('');
}
for (let y = 13; y <= 15; y++) {
  const rowArr = square.rows[y].split('');
  rowArr[0] = 'p';
  square.rows[y] = rowArr.join('');
}
fs.writeFileSync('data/maps/square.json', JSON.stringify(square, null, 2), 'utf8');
console.log('Updated data/maps/square.json');

// 6. Update beach.json with riverside transition
const beach = JSON.parse(fs.readFileSync('data/maps/beach.json', 'utf8'));
beach.spawns.from_riverside = [23, 14];
const beachTo = new Set(beach.transitions.map(t => t.to));
if (!beachTo.has('riverside')) {
  beach.transitions.push({
    "x": 24,
    "y": 13,
    "w": 1,
    "h": 3,
    "to": "riverside",
    "spawn": "from_beach"
  });
}
for (let y = 13; y <= 15; y++) {
  const rowArr = beach.rows[y].split('');
  rowArr[24] = 'p';
  beach.rows[y] = rowArr.join('');
}
fs.writeFileSync('data/maps/beach.json', JSON.stringify(beach, null, 2), 'utf8');
console.log('Updated data/maps/beach.json');

// 7. Update arcade.json with city transition
const arcade = JSON.parse(fs.readFileSync('data/maps/arcade.json', 'utf8'));
arcade.spawns.from_city = [11, 2];
const arcadeTo = new Set(arcade.transitions.map(t => t.to));
if (!arcadeTo.has('city')) {
  arcade.transitions.push({
    "x": 10,
    "y": 0,
    "w": 3,
    "h": 1,
    "to": "city",
    "spawn": "from_arcade"
  });
}
for (let x = 10; x <= 12; x++) {
  const rowArr = arcade.rows[0].split('');
  rowArr[x] = 'p';
  arcade.rows[0] = rowArr.join('');
}
fs.writeFileSync('data/maps/arcade.json', JSON.stringify(arcade, null, 2), 'utf8');
console.log('Updated data/maps/arcade.json');

// 8. Add Vietnamese strings for the new maps and hotspots
const vi = JSON.parse(fs.readFileSync('data/strings/vi.json', 'utf8'));
vi['map.cafe.name'] = 'Quán Cà phê Ven Biển';
vi['map.shrine.name'] = 'Đền Thờ Trên Đồi';
vi['map.city.name'] = 'Phố Thị Sầm Uất';
vi['map.riverside.name'] = 'Bờ Sông Thơ Mộng';

fs.writeFileSync('data/strings/vi.json', JSON.stringify(vi, null, 2), 'utf8');
console.log('Updated data/strings/vi.json with new map localizations');
