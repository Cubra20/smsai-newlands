// Loads the menu from the original website. Stock of 20 is SAMPLE data: set real counts before launch.
const { pool, tx } = require('./db');
const { CATS, MENU } = require('./menu-data');
async function seed() {
  await tx(async c => {
    if ((await c.query('select 1 from shops')).rowCount) return console.log('Already seeded, nothing changed');
    const one = async (sql, v) => (await c.query(sql + ' returning id', v)).rows[0].id;
    const shop = await one('insert into shops(name) values($1)', ['Newland’s Café']);
    const group = async (name, min, max, opts) => {
      const g = await one('insert into modifier_groups(shop_id,name,min_select,max_select) values($1,$2,$3,$4)', [shop, name, min, max]);
      for (const [n, price] of opts) await one('insert into modifier_options(group_id,name,price) values($1,$2,$3)', [g, n, price]);
      return g;
    };
    let position = 0;
    for (const [key, cat] of Object.entries(CATS)) {
      const cid = await one('insert into categories(shop_id,name,position) values($1,$2,$3)', [shop, cat.label, position++]);
      const groups = [];
      // Every hot drink on this menu costs 20 more in 12oz.
      if (cat.sizes) groups.push(await group(`Size (${cat.label})`, 1, 1, [['8oz', 0], ['12oz', 20]]));
      if (cat.add.length) groups.push(await group(`Add-ons (${cat.label})`, 0, cat.add.length, cat.add));
      for (const [name, price] of MENU[key]) {
        const p = await one('insert into products(category_id,name,price,stock) values($1,$2,$3,20)', [cid, name, price]);
        for (const g of groups) await c.query('insert into product_modifier_groups values($1,$2)', [p, g]);
      }
    }
    console.log('Seeded');
  });
}
if (require.main === module) seed().then(() => pool.end());
module.exports = seed;
