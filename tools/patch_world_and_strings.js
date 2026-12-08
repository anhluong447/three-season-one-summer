const fs = require('fs');

// 1. Patch World.js
let worldCode = fs.readFileSync('js/game/World.js', 'utf8');

// Replace this.ambient initialization in enter()
const oldEnterAmbient = "this.ambient = (m.ambient || []).map((a) => ({ npc: a, id: a.id, x: a.x, y: a.y, dir: 'down', step: 0 }));";
const newEnterAmbient = `this._refreshAmbient();`;

worldCode = worldCode.replace(oldEnterAmbient, newEnterAmbient);

// Add _refreshAmbient method before enter()
const enterHook = "enter(mapId, x, y, dir) {";
const refreshMethod = `_refreshAmbient() {
      const m = this.map;
      if (!m) return;
      const g = TS.GameState;
      const day = g ? g.day : 1;
      const slot = g ? g.slot : 0;
      const weather = g && g.weather ? g.weather() : 'sunny';
      let scheduled = [];
      if (TS.NPCScheduleManager) {
        scheduled = TS.NPCScheduleManager.getActiveNPCsForMap(m.id, day, slot, weather);
      }
      if (scheduled && scheduled.length > 0) {
        this.ambient = scheduled.map((s) => {
          const l = (TS.Art && TS.Art.look && TS.Art.look(s.id)) || {};
          const npcObj = {
            id: s.id,
            name: (TS.Strings && TS.Strings.get('villager.' + s.id + '.name')) || (s.id[0].toUpperCase() + s.id.slice(1)),
            _k: 'villager.' + s.id,
            color: l.body || '#999',
            dialogue: s.dialogue,
            activity: s.activity,
            lines: []
          };
          return { npc: npcObj, id: s.id, x: s.x, y: s.y, dir: s.dir || 'down', step: 0 };
        });
      } else {
        this.ambient = (m.ambient || []).map((a) => ({ npc: a, id: a.id, x: a.x, y: a.y, dir: a.dir || 'down', step: 0 }));
      }
    },

    enter(mapId, x, y, dir) {`;

worldCode = worldCode.replace(enterHook, refreshMethod);

// Update update() to auto-refresh ambient on slot/day/weather change
const updateHook = "if (!this.map) return;";
const updateRefresh = `if (!this.map) return;
      { const g = TS.GameState; const sk = this.mapId + '|' + (g ? g.day : 1) + '|' + (g ? g.slot : 0) + '|' + (g && g.weather ? g.weather() : 'sunny'); if (sk !== this._lastSlotKey) { this._lastSlotKey = sk; this._refreshAmbient(); } }`;

worldCode = worldCode.replace(updateHook, updateRefresh);

// Update nametag height in _drawHeroine and _drawNPC for proportional sprites (~76px height)
worldCode = worldCode.replace("y - 62, w, 14, 6); ctx.fill();\n      ctx.fillStyle = c.color || '#fff'; ctx.fillText(name, x, y - 51);", "y - 82, w, 14, 6); ctx.fill();\n      ctx.fillStyle = c.color || '#fff'; ctx.fillText(name, x, y - 71);");
worldCode = worldCode.replace("y - 60, w, 14, 6); ctx.fill();\n        ctx.fillStyle = '#e8e4f0'; ctx.fillText(name, x, y - 49);", "y - 82, w, 14, 6); ctx.fill();\n        ctx.fillStyle = '#e8e4f0'; ctx.fillText(name, x, y - 71);");

fs.writeFileSync('js/game/World.js', worldCode, 'utf8');
console.log('Successfully patched World.js with dynamic NPC scheduling and proportional nametags!');

// 2. Patch data/strings/vi.json with rich situational dialogue
const vi = JSON.parse(fs.readFileSync('data/strings/vi.json', 'utf8'));

const scheduleLines = {
  'villager.gen.fishing': 'Nước sông hôm nay êm lắm, cá hồi bơi ngược dòng nhiều vô kể!',
  'villager.gen.square': 'Đi dạo quanh quảng trường chút cho giãn gân cốt, già rồi mà...',
  'villager.gen.hotel': 'Làm hớp rượu hoa quả mát lạnh sau một ngày câu cá thì còn gì bằng!',
  'villager.gen.rain': 'Mưa to thế này ra khơi làm sao được, ngồi khách sạn nhâm nhi ly trà nóng thôi.',
  'villager.gen.arcade': 'Mấy cỗ máy này thời trẻ của lão làm gì có, nhìn tụi nhỏ gạt cần vui mắt thật.',
  'villager.bo.shrine': 'Đất đai quanh đền màu mỡ lắm, hoa anh đào mùa này nhờ vậy mà thắm sắc.',
  'villager.bo.square': 'Bồn hoa quảng trường này phải tưới nước đều đặn mới giữ được sắc tươi đón lễ hội.',
  'villager.bo.cafe': 'Uống tách cà phê đen nóng sau buổi làm vườn, cảm thấy khỏe ra bao nhiêu!',
  'villager.bo.library': 'Tôi đang tìm mấy cuốn sách cổ về cách ươm cây ăn quả nhiệt đới.',
  'villager.ume.shrine': 'Cầu cho thị trấn một mùa hè an lành, các cháu trẻ tuổi tìm được tình duyên đẹp.',
  'villager.ume.cafe': 'Trà hoa cúc ở quán này thanh nhẹ, hợp với khẩu vị của người già như ta.',
  'villager.ume.square': 'Băng ghế này chiều mát lắm, ngồi ngắm người qua lại thấy cuộc đời bình yên.',
  'villager.ume.rain': 'Mưa rơi tí tách trên mái ngói thư viện, ngồi đọc kinh sách thấy tâm tĩnh lặng.',
  'villager.lan.work': 'Chào buổi sáng! Cậu muốn dùng Espresso đậm vị hay Latte hạt dẻ thơm béo?',
  'villager.lan.arcade': 'Tan ca rồi! Phải làm vài ván gắp thú bông xả stress mới được!',
  'villager.lan.city': 'Khu phố đêm lên đèn đẹp ghê, gió biển thổi vào mát rượi.',
  'villager.lan.work_rain': 'Ngày mưa ngồi quán cà phê ngắm sóng biển là lãng mạn số một đấy!',
  'villager.rei.arcade': 'Combo 100 hit bài này khó kinh khủng, đừng làm tôi mất tập trung nha!',
  'villager.rei.city': 'Khu phố trung tâm có máy bán nước ngọt có ga phiên bản giới hạn đó!',
  'villager.rei.night': 'Tôi nhất định phải gắp bằng được con gấu bông hải cẩu kia trước khi máy đóng cửa!',
  'villager.pip.library': 'Cuốn tiểu thuyết này chương cao trào xúc động quá, không dứt ra nổi...',
  'villager.pip.riverside': 'Ngồi đọc sách dưới gốc liễu ven sông, nghe tiếng nước chảy róc rách thấy dễ vào đầu hơn hẳn.',
  'villager.pip.cafe': 'Vừa nhâm nhi cà phê vừa đọc tài liệu nghiên cứu là thói quen của tôi.',
  'villager.sora.city': 'Hàng lưu niệm mùa hè vịnh Shiomi đây! Có móc khóa vỏ sò phát sáng nhé!',
  'villager.sora.beach': 'Kem que đậu đỏ mát lạnh, kem dừa béo ngậy đây, ai ăn không nào!',
  'villager.sora.square': 'Quảng trường lúc nào cũng đông vui, bán đồ ăn vặt ở đây đắt hàng nhất.',
  'villager.hana.riverside': 'Những bông hoa dại ven sông có sức sống mãnh liệt ghê, cánh hoa mỏng manh mà thơm ngát.',
  'villager.hana.square': 'Hoa tươi hái sớm đây! Mua một nhành tặng người cậu thương đi nào!',
  'villager.hana.shrine': 'Em dâng một đóa bạch cúc lên đền thờ để cảm tạ thần linh phù hộ cho vụ hoa.',
  'villager.taro.square': 'Anh ơi chơi đuổi bắt với em đi! Em chạy nhanh nhất trường đấy!',
  'villager.taro.beach': 'Nhìn em ném viên sỏi lướt 5 vòng trên mặt nước biển nè, siêu chưa!',
  'villager.taro.arcade': 'Game lái xe đua này hay cực, em sắp phá kỷ lục điểm số của anh Kaito rồi!',
  'villager.mina.city': 'Chiếc váy ren màu kem ở cửa hiệu đằng kia trang nhã thật, rất hợp với tiệc trà.',
  'villager.mina.cafe': 'Ngồi ở bàn này góc nhìn ra biển đẹp mê hồn, chụp ảnh phong cảnh rất nghệ thuật.',
  'villager.mina.rooftop': 'Bầu trời đêm trên sân thượng đầy sao, ngắm nhìn thị trấn lung linh bên dưới thấy lòng thư thái.',
  'villager.ota.work': 'Chào mừng quý khách đến với khách sạn Shiomi Cove! Cậu cần hỗ trợ gì không ạ?',
  'villager.ota.walk': 'Hết ca trực rồi, đi dạo một vòng hít thở không khí biển trong lành thật sảng khoái.',
  'villager.oka.library': 'Sách là kho tàng tri thức quý giá, xin vui lòng giữ trật tự chung trong thư viện nhé.',
  'villager.oka.walk': 'Cây cầu đá bắc qua sông này đã có từ thời ông cố của tôi, vững chãi vô cùng.',
  'villager.hayashi.work': 'Cứ chơi thoải mái đi các bạn trẻ! Trung tâm trò chơi lúc nào cũng tràn ngập niềm vui!',
  'villager.hayashi.hotel': 'Uống cùng tôi một ly chứ? Quản lý một dàn máy game cả ngày cũng mỏi tay lắm đấy.',
  'villager.sunbather.beach': 'Nắng hè rực rỡ thế này không tắm nắng thì phí cả thanh xuân!',
  'villager.sunbather.cafe': 'Cho tôi một ly sinh tố xoài cam đá xay thật mát lạnh nhé!'
};

Object.assign(vi, scheduleLines);
fs.writeFileSync('data/strings/vi.json', JSON.stringify(vi, null, 2), 'utf8');
console.log('Successfully updated data/strings/vi.json with situational dialogue lines!');
