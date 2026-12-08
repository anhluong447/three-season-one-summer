const fs = require('fs');

const names = {
  "villager.gen.name": "Bác ngư dân Gen",
  "villager.bo.name": "Bác làm vườn Bo",
  "villager.ume.name": "Cụ bà Ume",
  "villager.lan.name": "Cô Lan Barista",
  "villager.rei.name": "Game thủ Rei",
  "villager.pip.name": "Mọt sách Pip",
  "villager.sora.name": "Người bán dạo Sora",
  "villager.hana.name": "Bé bán hoa Hana",
  "villager.taro.name": "Nhóc Taro",
  "villager.mina.name": "Tiểu thư Mina",
  "villager.ota.name": "Lễ tân Ota",
  "villager.oka.name": "Thủ thư Oka",
  "villager.hayashi.name": "Quản lý Hayashi",
  "villager.sunbather.name": "Cô gái tắm nắng",
  "villager.kenji.name": "Người giao hàng Kenji",
  "villager.tanaka.name": "Học giả Tanaka",
  "villager.patron.name": "Khách trọ Patron"
};

const vi = JSON.parse(fs.readFileSync('data/strings/vi.json', 'utf8'));
Object.assign(vi, names);
fs.writeFileSync('data/strings/vi.json', JSON.stringify(vi, null, 2), 'utf8');
console.log('Added 17 villager names to data/strings/vi.json');
