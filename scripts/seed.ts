import { eq } from 'drizzle-orm';
import { syncOrEnqueueAdd } from '@/memory/sync-queue';
import {
  buildMagicLinkUrl,
  encryptMagicToken,
  generateMagicToken,
  hashMagicToken,
} from '@/server/auth/magic-link';
import { hashPassword } from '@/server/auth/owner-session';
import { closeDb, db } from '@/server/db';
import {
  confirmOrderInLedger,
  createCustomerWithOpeningBalance,
  recordPaymentInLedger,
} from '@/server/db/ledger';
import {
  catalogItems,
  customers,
  orderItems,
  orders,
  paymentPromises,
  shops,
} from '@/server/db/schema';
import { env } from '@/server/env';

function getIstDateOffset(daysOffset: number): string {
  const target = new Date(Date.now() + daysOffset * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(target);
}

async function main(): Promise<void> {
  const shopName = env.DEMO_SHOP_NAME ?? 'Maa Tara Kirana Store';
  const ownerEmail = (env.DEMO_OWNER_EMAIL ?? 'owner@tabsync.test')
    .trim()
    .toLowerCase();
  const ownerPassword = env.DEMO_OWNER_PASSWORD ?? 'demo-khata-password';

  const existing = await db
    .select({ id: shops.id })
    .from(shops)
    .where(eq(shops.ownerEmail, ownerEmail))
    .limit(1);

  if (existing[0]) {
    console.log(
      `Demo shop "${ownerEmail}" is already seeded. Run "npm run db:reset" first to re-seed.`,
    );
    return;
  }

  console.log(`Seeding test-only demo shop "${shopName}"...`);
  const passwordHash = await hashPassword(ownerPassword);

  const [shop] = await db
    .insert(shops)
    .values({
      name: shopName,
      ownerEmail,
      ownerPasswordHash: passwordHash,
    })
    .returning();

  if (!shop) {
    throw new Error('Failed to insert demo shop.');
  }

  const catalogSeed = [
    {
      canonicalName: 'Aashirvaad Atta',
      aliases: ['atta', 'wheat flour', 'aata', 'আটা'],
      defaultUnit: 'kg',
      unitPricePaise: 6200,
    },
    {
      canonicalName: 'Miniket Rice',
      aliases: ['rice', 'miniket', 'chal', 'চাল', 'মিনিকেট চাল'],
      defaultUnit: 'kg',
      unitPricePaise: 6800,
    },
    {
      canonicalName: 'Fortune Mustard Oil',
      aliases: ['mustard oil', 'oil', 'sarso tel', 'sorsher tel', 'tel', 'সর্ষের তেল', 'তেল'],
      defaultUnit: 'L',
      unitPricePaise: 17500,
    },
    {
      canonicalName: 'Masoor Dal',
      aliases: ['dal', 'masoor', 'musur dal', 'ডাল', 'মসুর ডাল'],
      defaultUnit: 'kg',
      unitPricePaise: 13000,
    },
    {
      canonicalName: 'Loose Sugar',
      aliases: ['sugar', 'chini', 'চিনি'],
      defaultUnit: 'kg',
      unitPricePaise: 4800,
    },
    {
      canonicalName: 'Tata Salt',
      aliases: ['salt', 'nun', 'lobon', 'নুন', 'লবণ'],
      defaultUnit: 'kg',
      unitPricePaise: 2800,
    },
    {
      canonicalName: 'Amul Taaza Milk',
      aliases: ['milk', 'dudh', 'doodh', 'দুধ'],
      defaultUnit: 'L',
      unitPricePaise: 6600,
    },
    {
      canonicalName: 'Tata Tea Gold',
      aliases: ['tea', 'cha', 'cha pata', 'চা', 'চা পাতা'],
      defaultUnit: 'packet',
      unitPricePaise: 12000,
    },
    {
      canonicalName: 'Marie Gold Biscuit',
      aliases: ['biscuit', 'marie', 'biskut', 'বিস্কুট'],
      defaultUnit: 'packet',
      unitPricePaise: 3000,
    },
    {
      canonicalName: 'Farm Eggs',
      aliases: ['egg', 'eggs', 'dim', 'ডিম'],
      defaultUnit: 'dozen',
      unitPricePaise: 8400,
    },
    {
      canonicalName: 'Jyoti Potato',
      aliases: ['potato', 'aloo', 'alu', 'আলু'],
      defaultUnit: 'kg',
      unitPricePaise: 3200,
    },
    {
      canonicalName: 'Sunrise Haldi Powder',
      aliases: ['turmeric', 'haldi', 'holud', 'হলুদ'],
      defaultUnit: 'packet',
      unitPricePaise: 4500,
    },
  ];

  const insertedCatalog = await db
    .insert(catalogItems)
    .values(
      catalogSeed.map((item) => ({
        shopId: shop.id,
        canonicalName: item.canonicalName,
        aliases: item.aliases,
        defaultUnit: item.defaultUnit,
        unitPricePaise: item.unitPricePaise,
        isActive: true,
      })),
    )
    .returning();

  const findCat = (name: string) => {
    const found = insertedCatalog.find((c) => c.canonicalName === name);
    if (!found) {
      throw new Error(`Missing catalog item ${name}`);
    }
    return found;
  };

  const rice = findCat('Miniket Rice');
  const oil = findCat('Fortune Mustard Oil');
  const atta = findCat('Aashirvaad Atta');
  const dal = findCat('Masoor Dal');
  const tea = findCat('Tata Tea Gold');
  const sugar = findCat('Loose Sugar');

  const seededLinks: Array<{ name: string; lang: string; url: string }> = [];

  const createSeedCustomer = async (cfg: {
    name: string;
    phone: string;
    openingBalancePaise: number;
    preferredLanguage: 'en' | 'bn' | 'banglish';
    quickNote?: string;
  }) => {
    const rawToken = generateMagicToken();
    const customer = await createCustomerWithOpeningBalance({
      shopId: shop.id,
      name: cfg.name,
      phone: cfg.phone,
      magicTokenHash: hashMagicToken(rawToken),
      magicTokenEncrypted: encryptMagicToken(rawToken),
      openingBalancePaise: cfg.openingBalancePaise,
      preferredLanguage: cfg.preferredLanguage,
      quickNote: cfg.quickNote,
    });
    const url = buildMagicLinkUrl(rawToken);
    seededLinks.push({ name: cfg.name, lang: cfg.preferredLanguage, url });
    return customer;
  };

  // 1. Subhashis Sen — Banglish, overdue promise + confirmed delivery + rich history
  const subhashis = await createSeedCustomer({
    name: 'Subhashis Sen',
    phone: '9000000001',
    openingBalancePaise: 32000, // ₹320.00 carried over
    preferredLanguage: 'banglish',
    quickNote:
      'Usually orders 5 kg Miniket Rice, 1 L Fortune Mustard Oil, and 1 kg Masoor Dal every week. Prefers evening delivery and settles khata on Saturdays.',
  });

  const [subhashisOrder] = await db
    .insert(orders)
    .values({
      shopId: shop.id,
      customerId: subhashis.id,
      source: 'customer_magic_link',
      status: 'draft',
      rawInputText: 'ager moto 5kg chal, 1L sorsher tel',
      draftedFromMemory: true,
      totalPaise: 51500,
    })
    .returning();

  await db.insert(orderItems).values([
    {
      orderId: subhashisOrder!.id,
      catalogItemId: rice.id,
      itemName: rice.canonicalName,
      quantity: '5.000',
      unit: rice.defaultUnit,
      unitPricePaise: rice.unitPricePaise,
      lineTotalPaise: 34000,
      isUnpriced: false,
    },
    {
      orderId: subhashisOrder!.id,
      catalogItemId: oil.id,
      itemName: oil.canonicalName,
      quantity: '1.000',
      unit: oil.defaultUnit,
      unitPricePaise: oil.unitPricePaise,
      lineTotalPaise: 17500,
      isUnpriced: false,
    },
  ]);

  await confirmOrderInLedger({
    shopId: shop.id,
    customerId: subhashis.id,
    orderId: subhashisOrder!.id,
  });

  await db.insert(paymentPromises).values({
    shopId: shop.id,
    customerId: subhashis.id,
    promisedAmountPaise: 50000,
    promisedDate: getIstDateOffset(-2),
    status: 'pending',
    note: 'Promised to pay via UPI after weekend market',
  });

  await syncOrEnqueueAdd({
    shopId: shop.id,
    customerId: subhashis.id,
    spaceId: subhashis.geniffySpaceId,
    input: {
      title: 'Subhashis weekly habit & promise',
      externalId: `seed-subhashis-${subhashis.id}`,
      text: `${subhashis.quickNote} Last confirmed order: 5 kg Miniket Rice and 1 L Fortune Mustard Oil (₹515.00). Promised ₹500.00 payment.`,
    },
    markLearning: true,
  });

  // 2. Ananya Chatterjee — Bengali script, promise due TODAY + pending delivery
  const ananya = await createSeedCustomer({
    name: 'Ananya Chatterjee',
    phone: '9000000002',
    openingBalancePaise: 24000,
    preferredLanguage: 'bn',
    quickNote:
      'নিয়মিত ২ কেজি আটা, ১ লিটার সর্ষের তেল আর ১ প্যাকেট চা পাতা নেয়। দুপুর ১২টার আগে ডেলিভারি পছন্দ করেন।',
  });

  const [ananyaOrder] = await db
    .insert(orders)
    .values({
      shopId: shop.id,
      customerId: ananya.id,
      source: 'owner_shorthand',
      status: 'draft',
      rawInputText: '২ কেজি আটা আর ১ প্যাকেট চা পাতা',
      draftedFromMemory: true,
      totalPaise: 24400,
    })
    .returning();

  await db.insert(orderItems).values([
    {
      orderId: ananyaOrder!.id,
      catalogItemId: atta.id,
      itemName: atta.canonicalName,
      quantity: '2.000',
      unit: atta.defaultUnit,
      unitPricePaise: atta.unitPricePaise,
      lineTotalPaise: 12400,
      isUnpriced: false,
    },
    {
      orderId: ananyaOrder!.id,
      catalogItemId: tea.id,
      itemName: tea.canonicalName,
      quantity: '1.000',
      unit: tea.defaultUnit,
      unitPricePaise: tea.unitPricePaise,
      lineTotalPaise: 12000,
      isUnpriced: false,
    },
  ]);

  await confirmOrderInLedger({
    shopId: shop.id,
    customerId: ananya.id,
    orderId: ananyaOrder!.id,
  });

  await db.insert(paymentPromises).values({
    shopId: shop.id,
    customerId: ananya.id,
    promisedAmountPaise: 40000,
    promisedDate: getIstDateOffset(0),
    status: 'pending',
    note: 'Will pay cash at delivery today',
  });

  await syncOrEnqueueAdd({
    shopId: shop.id,
    customerId: ananya.id,
    spaceId: ananya.geniffySpaceId,
    input: {
      title: 'Ananya regular order habit',
      externalId: `seed-ananya-${ananya.id}`,
      text: `${ananya.quickNote} Usual items: 2 kg Aashirvaad Atta, 1 L Fortune Mustard Oil, 1 packet Tata Tea Gold.`,
    },
    markLearning: true,
  });

  // 3. Ramesh Halder — English, delivered order + partial payment (otherDues)
  const ramesh = await createSeedCustomer({
    name: 'Ramesh Halder',
    phone: '9000000003',
    openingBalancePaise: 15000,
    preferredLanguage: 'en',
    quickNote: 'Usually takes 2 kg Masoor Dal and 2 kg Loose Sugar every fortnight.',
  });

  const [rameshOrder] = await db
    .insert(orders)
    .values({
      shopId: shop.id,
      customerId: ramesh.id,
      source: 'owner_shorthand',
      status: 'draft',
      rawInputText: '2 kg masoor dal, 2 kg sugar',
      draftedFromMemory: false,
      totalPaise: 35600,
    })
    .returning();

  await db.insert(orderItems).values([
    {
      orderId: rameshOrder!.id,
      catalogItemId: dal.id,
      itemName: dal.canonicalName,
      quantity: '2.000',
      unit: dal.defaultUnit,
      unitPricePaise: dal.unitPricePaise,
      lineTotalPaise: 26000,
      isUnpriced: false,
    },
    {
      orderId: rameshOrder!.id,
      catalogItemId: sugar.id,
      itemName: sugar.canonicalName,
      quantity: '2.000',
      unit: sugar.defaultUnit,
      unitPricePaise: sugar.unitPricePaise,
      lineTotalPaise: 9600,
      isUnpriced: false,
    },
  ]);

  await confirmOrderInLedger({
    shopId: shop.id,
    customerId: ramesh.id,
    orderId: rameshOrder!.id,
  });

  await db
    .update(orders)
    .set({ status: 'delivered', deliveredAt: new Date() })
    .where(eq(orders.id, rameshOrder!.id));

  await recordPaymentInLedger({
    shopId: shop.id,
    customerId: ramesh.id,
    amountPaise: 20000,
    method: 'cash',
    note: 'Partial cash received at shop',
  });

  await syncOrEnqueueAdd({
    shopId: shop.id,
    customerId: ramesh.id,
    spaceId: ramesh.geniffySpaceId,
    input: {
      title: 'Ramesh khata profile',
      externalId: `seed-ramesh-${ramesh.id}`,
      text: `${ramesh.quickNote} Paid ₹200.00 cash partially.`,
    },
    markLearning: true,
  });

  // 4. Mousumi Das — Advance Credit (-₹45.00 from overpayment)
  const mousumi = await createSeedCustomer({
    name: 'Mousumi Das',
    phone: '9000000004',
    openingBalancePaise: 15500,
    preferredLanguage: 'en',
    quickNote: 'Usually buys 2 kg Aashirvaad Atta and keeps advance credit.',
  });

  await recordPaymentInLedger({
    shopId: shop.id,
    customerId: mousumi.id,
    amountPaise: 20000,
    method: 'upi',
    note: 'Paid ₹200 via UPI; keep ₹45 advance',
  });

  await syncOrEnqueueAdd({
    shopId: shop.id,
    customerId: mousumi.id,
    spaceId: mousumi.geniffySpaceId,
    input: {
      title: 'Mousumi advance credit note',
      externalId: `seed-mousumi-${mousumi.id}`,
      text: `${mousumi.quickNote} Currently holds ₹45.00 advance credit.`,
    },
    markLearning: true,
  });

  // 5. Bikramjit Roy — Brand-new first-time customer (0 balance, NO memory)
  await createSeedCustomer({
    name: 'Bikramjit Roy',
    phone: '9000000005',
    openingBalancePaise: 0,
    preferredLanguage: 'en',
  });

  // 6. Anil — Demo script customer: ₹800 due, 2 missed promises in last 90 days (High risk)
  const anil = await createSeedCustomer({
    name: 'Anil',
    phone: '9000000006',
    openingBalancePaise: 80000, // ₹800.00 due
    preferredLanguage: 'en',
    quickNote: 'Regular tea and sugar buyer.',
  });

  const [anilOrder] = await db
    .insert(orders)
    .values({
      shopId: shop.id,
      customerId: anil.id,
      source: 'owner_manual',
      status: 'draft',
      rawInputText: '1 packet Tata Tea Gold, 1 kg Loose Sugar',
      draftedFromMemory: false,
      totalPaise: tea.unitPricePaise + sugar.unitPricePaise,
    })
    .returning();

  await db.insert(orderItems).values([
    {
      orderId: anilOrder!.id,
      catalogItemId: tea.id,
      itemName: tea.canonicalName,
      quantity: '1.000',
      unit: tea.defaultUnit,
      unitPricePaise: tea.unitPricePaise,
      lineTotalPaise: tea.unitPricePaise,
      isUnpriced: false,
    },
    {
      orderId: anilOrder!.id,
      catalogItemId: sugar.id,
      itemName: sugar.canonicalName,
      quantity: '1.000',
      unit: sugar.defaultUnit,
      unitPricePaise: sugar.unitPricePaise,
      lineTotalPaise: sugar.unitPricePaise,
      isUnpriced: false,
    },
  ]);

  await confirmOrderInLedger({
    shopId: shop.id,
    customerId: anil.id,
    orderId: anilOrder!.id,
  });

  await recordPaymentInLedger({
    shopId: shop.id,
    customerId: anil.id,
    amountPaise: tea.unitPricePaise + sugar.unitPricePaise,
    method: 'cash',
    note: 'Settled earlier tea & sugar order',
  });

  const anilCreatedEarly = new Date(Date.now() - 21 * 86_400_000);
  const anilPromises = await db.insert(paymentPromises).values([
    {
      shopId: shop.id,
      customerId: anil.id,
      promisedAmountPaise: 30000, // ₹300
      promisedDate: getIstDateOffset(-14),
      status: 'broken',
      note: 'Promised ₹300 two weeks ago',
      createdAt: anilCreatedEarly,
      updatedAt: anilCreatedEarly,
    },
    {
      shopId: shop.id,
      customerId: anil.id,
      promisedAmountPaise: 50000, // ₹500
      promisedDate: getIstDateOffset(-7),
      status: 'broken',
      note: 'Promised ₹500 last week',
      createdAt: new Date(Date.now() - 10 * 86_400_000),
      updatedAt: new Date(Date.now() - 10 * 86_400_000),
    },
  ]).returning();

  for (const promise of anilPromises) {
    await syncOrEnqueueAdd({
      shopId: shop.id,
      customerId: anil.id,
      spaceId: anil.geniffySpaceId,
      input: {
        title: `Payment promise from ${anil.name}`,
        externalId: `promise-${promise.id}`,
        labels: { kind: 'promise' },
        text: `${anil.name} promised to pay ₹${(promise.promisedAmountPaise / 100).toFixed(2)} on ${promise.promisedDate}.${promise.note ? ` Note: ${promise.note}` : ''}`,
      },
      markLearning: false,
    });
  }

  // 7. Priya Chatterjee — Normal reliable regular (3 settled orders, prompt payer)
  const priya = await createSeedCustomer({
    name: 'Priya Chatterjee',
    phone: '9000000007',
    openingBalancePaise: 0,
    preferredLanguage: 'bn',
    quickNote: 'Buys groceries every week and settles promptly via UPI.',
  });

  for (let i = 0; i < 3; i += 1) {
    const [pOrder] = await db
      .insert(orders)
      .values({
        shopId: shop.id,
        customerId: priya.id,
        source: 'owner_manual',
        status: 'draft',
        rawInputText: '1 kg Aashirvaad Atta, 1 kg Masoor Dal',
        draftedFromMemory: false,
        totalPaise: atta.unitPricePaise + dal.unitPricePaise,
      })
      .returning();

    await db.insert(orderItems).values([
      {
        orderId: pOrder!.id,
        catalogItemId: atta.id,
        itemName: atta.canonicalName,
        quantity: '1.000',
        unit: atta.defaultUnit,
        unitPricePaise: atta.unitPricePaise,
        lineTotalPaise: atta.unitPricePaise,
        isUnpriced: false,
      },
      {
        orderId: pOrder!.id,
        catalogItemId: dal.id,
        itemName: dal.canonicalName,
        quantity: '1.000',
        unit: dal.defaultUnit,
        unitPricePaise: dal.unitPricePaise,
        lineTotalPaise: dal.unitPricePaise,
        isUnpriced: false,
      },
    ]);

    await confirmOrderInLedger({
      shopId: shop.id,
      customerId: priya.id,
      orderId: pOrder!.id,
    });

    await recordPaymentInLedger({
      shopId: shop.id,
      customerId: priya.id,
      amountPaise: atta.unitPricePaise + dal.unitPricePaise,
      method: 'upi',
      note: `Settled weekly order #${i + 1}`,
    });
  }

  // 8. Tapas Mondal — Watch risk (1 missed promise in last 90 days, ₹450 due)
  const tapas = await createSeedCustomer({
    name: 'Tapas Mondal',
    phone: '9000000008',
    openingBalancePaise: 45000, // ₹450 due
    preferredLanguage: 'banglish',
    quickNote: 'Missed one promise recently; usually pays after reminder.',
  });

  await db.insert(paymentPromises).values([
    {
      shopId: shop.id,
      customerId: tapas.id,
      promisedAmountPaise: 20000,
      promisedDate: getIstDateOffset(-25),
      status: 'kept',
      paidAmountPaise: 20000,
      note: 'Kept earlier promise',
      createdAt: new Date(Date.now() - 30 * 86_400_000),
      updatedAt: new Date(Date.now() - 25 * 86_400_000),
    },
    {
      shopId: shop.id,
      customerId: tapas.id,
      promisedAmountPaise: 45000,
      promisedDate: getIstDateOffset(-5),
      status: 'broken',
      note: 'Promised ₹450 five days ago',
      createdAt: new Date(Date.now() - 10 * 86_400_000),
      updatedAt: new Date(Date.now() - 10 * 86_400_000),
    },
    {
      shopId: shop.id,
      customerId: tapas.id,
      promisedAmountPaise: 45000,
      promisedDate: getIstDateOffset(2),
      status: 'open',
      note: 'Follow-up promise in 2 days',
    },
  ]);

  // 9. Kavita Sharma — High risk (due ₹1,200 exceeds ₹1,000 credit limit)
  const kavita = await createSeedCustomer({
    name: 'Kavita Sharma',
    phone: '9000000009',
    openingBalancePaise: 120000, // ₹1,200 due
    preferredLanguage: 'en',
    quickNote: 'Credit limit set at ₹1,000.',
  });

  await db
    .update(customers)
    .set({ creditLimitPaise: 100000 }) // ₹1,000 credit limit
    .where(eq(customers.id, kavita.id));

  await db.insert(paymentPromises).values([
    {
      shopId: shop.id,
      customerId: kavita.id,
      promisedAmountPaise: 30000,
      promisedDate: getIstDateOffset(-20),
      status: 'kept',
      paidAmountPaise: 30000,
      note: 'Paid on time last month',
      createdAt: new Date(Date.now() - 25 * 86_400_000),
      updatedAt: new Date(Date.now() - 20 * 86_400_000),
    },
    {
      shopId: shop.id,
      customerId: kavita.id,
      promisedAmountPaise: 30000,
      promisedDate: getIstDateOffset(-12),
      status: 'kept',
      paidAmountPaise: 30000,
      note: 'Paid on time two weeks ago',
      createdAt: new Date(Date.now() - 16 * 86_400_000),
      updatedAt: new Date(Date.now() - 12 * 86_400_000),
    },
    {
      shopId: shop.id,
      customerId: kavita.id,
      promisedAmountPaise: 60000,
      promisedDate: getIstDateOffset(1),
      status: 'open',
      note: 'Promised ₹600 tomorrow',
    },
  ]);

  console.log('\nSeed complete! (Test data only)');
  console.log('----------------------------------------');
  console.log(`Owner Login URL : ${env.NEXT_PUBLIC_APP_URL}/login`);
  console.log(`Owner Email     : ${ownerEmail}`);
  console.log(`Owner Password  : ${ownerPassword}`);
  console.log('Customer Magic Links:');
  for (const link of seededLinks) {
    console.log(`  - ${link.name} (${link.lang}): ${link.url}`);
  }
  console.log('----------------------------------------\n');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
