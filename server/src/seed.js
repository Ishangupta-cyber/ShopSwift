/**
 * Seeds the database with an admin, a demo user and sample products.
 *   npm run seed            -> seed (keeps existing data)
 *   npm run seed -- --fresh -> wipe users/products/carts/orders first
 *   npm run seed -- --count=5000 -> generate extra products (for load testing later)
 */
import mongoose from 'mongoose';
import { connectDB } from './config/db.js';
import { Cart } from './models/Cart.js';
import { Order } from './models/Order.js';
import { CATEGORIES, Product, slugify } from './models/Product.js';
import { User } from './models/User.js';

const args = process.argv.slice(2);
const fresh = args.includes('--fresh');
const extraCount = Number(args.find((a) => a.startsWith('--count='))?.split('=')[1] || 0);

const img = (seed) => `https://picsum.photos/seed/${seed}/600/600`;

const baseProducts = [
  ['Wireless Noise-Cancelling Headphones', 'electronics', 'Sonic', 4999, 40],
  ['Mechanical Keyboard RGB', 'electronics', 'KeyPro', 3499, 25],
  ['4K Action Camera', 'electronics', 'Snapr', 7999, 8],
  ['Smart Fitness Band', 'electronics', 'Pulse', 1999, 60],
  ['Classic Denim Jacket', 'fashion', 'UrbanFit', 2499, 30],
  ['Running Sneakers', 'fashion', 'Stride', 3299, 3],
  ['Cotton Crew T-Shirt (Pack of 3)', 'fashion', 'Basics', 899, 100],
  ['Ceramic Pour-Over Coffee Set', 'home', 'Brewly', 1499, 15],
  ['Memory Foam Pillow', 'home', 'DreamRest', 1299, 45],
  ['LED Desk Lamp', 'home', 'Lumo', 999, 2],
  ['Clean Code (Paperback)', 'books', 'Prentice Hall', 699, 20],
  ['Designing Data-Intensive Applications', 'books', "O'Reilly", 1899, 12],
  ['Yoga Mat 6mm', 'sports', 'FlexCore', 799, 50],
  ['Adjustable Dumbbells 20kg', 'sports', 'IronGrip', 5499, 5],
  ['Vitamin C Face Serum', 'beauty', 'GlowLab', 549, 70],
  ['Beard Grooming Kit', 'beauty', 'Groomly', 1199, 18],
];

function makeProduct([name, category, brand, price, stock], i) {
  return {
    name,
    slug: slugify(name),
    description: `${name} by ${brand}. High quality ${category} product, built to last and loved by thousands of customers.`,
    price,
    category,
    brand,
    stock,
    images: [img(slugify(name))],
    rating: Math.round((3.5 + ((i * 7) % 15) / 10) * 10) / 10,
    numReviews: (i * 13) % 200,
  };
}

function generateProducts(count, offset) {
  const adjectives = ['Premium', 'Eco', 'Ultra', 'Classic', 'Pro', 'Smart', 'Compact', 'Deluxe'];
  const nouns = ['Bottle', 'Backpack', 'Speaker', 'Watch', 'Notebook', 'Shoes', 'Lamp', 'Mug'];
  return Array.from({ length: count }, (_, k) => {
    const i = offset + k;
    const name = `${adjectives[i % adjectives.length]} ${nouns[(i * 3) % nouns.length]} ${i}`;
    return makeProduct(
      [name, CATEGORIES[i % CATEGORIES.length], `Brand${i % 40}`, 199 + ((i * 37) % 9800), (i * 11) % 120],
      i
    );
  });
}

async function seed() {
  await connectDB();

  if (fresh) {
    await Promise.all([User.deleteMany(), Product.deleteMany(), Cart.deleteMany(), Order.deleteMany()]);
    console.log('Cleared existing data');
  }

  const users = [
    { name: 'Admin', email: 'admin@shopswift.dev', password: 'admin123', role: 'admin' },
    { name: 'Demo User', email: 'user@shopswift.dev', password: 'user123', role: 'user' },
  ];
  for (const u of users) {
    if (!(await User.exists({ email: u.email }))) await User.create(u);
  }

  const products = [...baseProducts.map(makeProduct), ...generateProducts(extraCount, baseProducts.length)];
  const ops = products.map((p) => ({
    updateOne: { filter: { slug: p.slug }, update: { $setOnInsert: p }, upsert: true },
  }));
  const result = await Product.bulkWrite(ops, { ordered: false });

  console.log(`Users ready: admin@shopswift.dev / admin123, user@shopswift.dev / user123`);
  console.log(`Products inserted: ${result.upsertedCount} (total ${await Product.countDocuments()})`);
}

seed()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.connection.close());
