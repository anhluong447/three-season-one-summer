import json

new_strings = {
  "ending.ending_damaged_bond_mira.title": "Những bước chạy lệch nhịp",
  "ending.ending_damaged_bond_mira.epilogue.0": "Chuyến tàu chậm rãi lăn bánh dưới cơn mưa phùn bảng lảng xám xịt. Mira đứng trên sân ga, hai tay ôm chiếc áo len mượn của bạn, ánh mắt vừa dịu dàng vừa phảng phất nét trầm ngâm e dè. Cô ấy đứng đó cho đến khi đoàn tàu khuất hẳn sau khúc quanh eo biển, không có tiếng gọi với thất thanh, cũng không có cuộc đua nước rút ra tận mỏm cầu tàu.",
  "ending.ending_damaged_bond_mira.epilogue.1": "Hai người đã ở bên nhau, nhưng sự tĩnh lặng giữa hai bờ vai vẫn còn nhớ rõ những cuộc hẹn bị lỡ và những hồi chuông điện thoại đổ dồn trong vô vọng. Mỗi khi khớp gối trở đau trước cơn mưa rào, Mira vẫn có thói quen ngồi xoa nắn một mình trước khi cất lời chia sẻ cùng bạn.",
  "ending.ending_damaged_bond_mira.epilogue.2": "Tình yêu không thể xóa nhòa đi những vết xước của mùa hè năm ấy; nó chỉ cho cả hai một lý do chân thành để tiếp tục nỗ lực hàn gắn. Từng cánh thư gửi từ vịnh Shiomi đều cẩn trọng, chân thành và đong đầy sự thấu hiểu. Đó không phải câu chuyện cổ tích ngọt lịm như nắng tháng Bảy, nhưng đó là hiện thực—một tình cảm vững chãi thuộc về chính hai người.",

  "ending.ending_bittersweet_closure.title": "Sóng biển vẫn xô bờ",
  "ending.ending_bittersweet_closure.epilogue.0": "Buổi sáng ngày thứ ba mươi trong vắt và se lạnh. Trên sân ga thị trấn, bạn và cô ấy chạm ánh mắt nhau lần cuối cùng. Không hề có những màn trách móc ồn ào, không có sự ghen tuông cay đắng hay tranh giành hão huyền.",
  "ending.ending_bittersweet_closure.epilogue.1": "Cả hai đều thấu hiểu khoảng cách đã âm thầm mở ra giữa đôi bên, đón nhận sự thật bằng phong thái điềm tĩnh và tôn trọng của những người đã nỗ lực hết lòng. Cô ấy mỉm cười chúc bạn thượng lộ bình an trên chuyến tàu trở về thành phố, và lần đầu tiên sau nhiều tuần, nụ cười ấy hoàn toàn nhẹ nhõm không chút gợn lòng.",
  "ending.ending_bittersweet_closure.epilogue.2": "Có những cuộc chia ly là vết thương sâu hoắm, nhưng cuộc chia tay này lại là sự giải thoát thanh thản. Bạn bước lên tàu với tâm thế nhẹ nhàng hơn tưởng tượng, cất giữ những kỷ niệm ấm áp đẹp đẽ nhất và rời khỏi thị trấn nhỏ mà không mang theo bất kỳ hối tiếc nào.",

  "ending.ending_self_inflicted_loss.title": "Những lời hứa rỗng",
  "ending.ending_self_inflicted_loss.epilogue.0": "Kim đồng hồ nhà ga điểm đúng mười hai giờ trưa. Không có một bóng người nào đến tiễn bạn. Sân ga vắng lặng đến rợn ngợp, chỉ có tiếng lá khô xào xạc cuốn qua nền xi măng xám xịt.",
  "ending.ending_self_inflicted_loss.epilogue.1": "Bạn không thể đổ lỗi cho Kaito, và càng không thể trách cứ thị trấn này. Bạn nhớ rõ từng lời hứa thốt ra bốc đồng trong buổi chiều rực nắng rồi bị lãng quên dễ dãi khi màn đêm buông xuống. Bạn nhớ những lần có người đứng đợi mòn mỏi bên cầu tàu trong khi bạn đang mải mê ở một nơi nào khác.",
  "ending.ending_self_inflicted_loss.epilogue.2": "Đoàn tàu sắt rít lên từng hồi nặng nề qua bờ biển. Trong túi áo là chiếc vé khứ hồi mà bạn biết mình sẽ không bao giờ dùng đến nữa. Bài học đắt giá nhất của vịnh Shiomi là: sự gắn kết không phải một tài khoản vô hạn để tùy tiện tiêu xài, và chẳng ai có nghĩa vụ phải đứng đợi bạn suốt một đời."
}

f = 'data/strings/vi.json'
with open(f, 'r', encoding='utf-8') as fp:
    vi = json.load(fp)

vi.update(new_strings)

with open(f, 'w', encoding='utf-8', newline='\n') as fp:
    json.dump(vi, fp, ensure_ascii=False, indent=2)

print(f"Successfully updated vi.json with {len(new_strings)} strings. Total: {len(vi)}")
