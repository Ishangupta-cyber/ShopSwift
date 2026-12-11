/**
 * Creates the indexes declared in the schemas (and drops ones that were removed).
 * Run on deploy, because autoIndex is disabled in production:
 *   npm run indexes:sync
 */
import mongoose from 'mongoose';
import { connectDB } from '../config/db.js';
import { Cart } from '../models/Cart.js';
import { FlashSale } from '../models/FlashSale.js';
import { Order } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { User } from '../models/User.js';

async function main() {
  await connectDB();
  for (const model of [User, Product, Cart, Order, FlashSale]) {
    const dropped = await model.syncIndexes();
    const indexes = await model.collection.indexes();
    console.log(
      `${model.modelName.padEnd(10)} ${indexes.length} indexes` +
        (dropped.length ? ` (dropped: ${dropped.join(', ')})` : '')
    );
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.connection.close());
