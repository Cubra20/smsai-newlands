// Sample menu copied from the original script.js
const CATS = {
  hot:    {folder:'hot collections',    label:'Hot',    sizes:['8oz','12oz'], add:[['Extra Espresso',40]]},
  iced:   {folder:'iced collections',   label:'Iced',   add:[['Upsize',25],['Extra Espresso',40]]},
  frappe: {folder:'frappe collections', label:'Frappe', add:[['Upsize',25]]},
  fizz:   {folder:'fizz collections',   label:'Fizz',   add:[['Upsize',10],['Sinkers',20]]},
  brewed: {folder:'brewed collections', label:'Brewed', add:[]},
  meals:  {folder:'meal collections',   label:'Meals',  add:[['Extra Rice',25],['Extra Egg',20]]}
};
const MENU = {
  meals:[['Soy Garlic Chicken',159],['Breaded Porkchop',179],['Boneless Bangus',169],['Tocilog',149],['Hotsilog',139],['Longsilog',149],['Corned Beef Silog',149],['Fried Pork Belly',179],['Fried Pork Chop',179]],
  iced:[['Iced Americano',80],['Iced Spanish Latte',125],['Iced Matcha Latte',125],['Iced Vanilla Latte',125],['Iced Caramel Macchiato',125],['Iced Cappuccino',125],['Iced Strawberry Matcha',150],['Iced Mocha Latte',125],['Iced Hazelnut Latte',125],['Iced Salted Caramel Latte',125],['Iced Chocolate Latte',125]],
  frappe:[['Strawberry Frappe',150],['Blueberry Frappe',150],['Matcha Frappe',150],['Mocha Frappe',150],['Caramel / Salted Frappe',150],['Coffee Jelly Frappe',150],['Java Chip Frappe',150],['Cookies and Cream Frappe',150],['Green Apple Frappe',150]],
  fizz:[['Strawberry Fizz',120],['Blueberry Fizz',120],['Green Apple Fizz',120],['Mango Fizz',120],['Blue Curacao Fizz',120],['Lemon Fizz',120],['Passion Fruit Fizz',120],['Sparkling Americano Fizz',120]],
  hot:[['Latte',80,100],['Americano',60,80],['Matcha Latte',100,120],['Cappuccino',80,100],['Spanish Latte',100,120],['Chocolate Latte',100,120],['Caramel Macchiato',100,120],['Vanilla Latte',100,120],['Herbal Tea',50,70]],
  brewed:[['French Press',120],['Chemex Pour Over',150],['Siphon Brewer',200],['V60 Dripper',150]]
};
module.exports={CATS,MENU};
