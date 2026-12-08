const fs = require('fs');

const d = JSON.parse(fs.readFileSync('data/decor.json', 'utf8'));

// Filter out decor that blocks the road in square (rows 4..7, cols 21..24)
d.square = d.square.filter(it => {
  if (it.x >= 21 && it.x <= 24 && it.y >= 4 && it.y <= 7 && it.solid) {
    console.log('Removing blocking solid decor in square:', it);
    return false;
  }
  return true;
});

fs.writeFileSync('data/decor.json', JSON.stringify(d, null, 2), 'utf8');
console.log('Cleaned square decor.');
