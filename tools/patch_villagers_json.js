const fs = require('fs');

const names = {
  gen: 'Bác ngư dân Gen',
  bo: 'Bác làm vườn Bo',
  ume: 'Cụ bà Ume',
  lan: 'Cô Lan Barista',
  rei: 'Game thủ Rei',
  pip: 'Mọt sách Pip',
  sora: 'Người bán dạo Sora',
  hana: 'Bé bán hoa Hana',
  taro: 'Nhóc Taro',
  mina: 'Tiểu thư Mina',
  ota: 'Lễ tân Ota',
  oka: 'Thủ thư Oka',
  hayashi: 'Quản lý Hayashi',
  sunbather: 'Cô gái tắm nắng'
};

const v = JSON.parse(fs.readFileSync('data/villagers.json', 'utf8'));
for (const [id, name] of Object.entries(names)) {
  if (v[id]) {
    v[id].name = name;
  }
}
fs.writeFileSync('data/villagers.json', JSON.stringify(v, null, 2), 'utf8');
console.log('Patched data/villagers.json with localized names for all 14 villagers!');
