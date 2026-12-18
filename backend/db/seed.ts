import crypto from 'crypto';
import QRCode from 'qrcode';
import { asc, count, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  foodCategories,
  invoices,
  menuItems,
  notifications,
  offers,
  orderItems,
  orders,
  paymentTransactions,
  payments,
  reservations,
  restaurantSettings,
  restaurantTables,
  reviews,
  roles,
  users,
} from './schema.ts';

let seedComplete = false;
let seedInFlight: Promise<void> | null = null;
let lastVerifiedQrBaseUrl = '';
let qrSyncInFlight: Promise<void> | null = null;

export function isTrustedPublicQrBaseUrl(baseUrl: string): boolean {
  if (!baseUrl) return false;
  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const hostname = parsed.hostname.toLowerCase();
    if (!hostname || hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '0.0.0.0') {
      return false;
    }
    if (hostname.startsWith('ais-dev-')) {
      return false;
    }
    return parsed.protocol === 'https:' || hostname.endsWith('.run.app') || hostname.endsWith('.a.run.app');
  } catch {
    return false;
  }
}

export async function generateTableQrDataUrl(tableNumber: string, baseUrl: string): Promise<{ qrCodeDataUrl: string; qrPath: string }> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const qrPath = `/?table=${encodeURIComponent(tableNumber)}`;
  const targetUrl = cleanBase ? `${cleanBase}${qrPath}` : qrPath;
  const qrCodeDataUrl = await QRCode.toDataURL(targetUrl, {
    width: 320,
    margin: 2,
    color: {
      dark: '#18181B',
      light: '#FFFFFF',
    },
  });
  return { qrCodeDataUrl, qrPath };
}

export async function syncTableQrUrlsIfNeeded(baseUrl: string): Promise<void> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  if (!isTrustedPublicQrBaseUrl(cleanBase)) return;
  if (lastVerifiedQrBaseUrl === cleanBase) return;
  if (qrSyncInFlight) return qrSyncInFlight;

  qrSyncInFlight = (async () => {
    try {
      const existingTables = await db.select().from(restaurantTables).orderBy(asc(restaurantTables.id));
      if (existingTables.length === 0) {
        lastVerifiedQrBaseUrl = cleanBase;
        return;
      }

      const first = existingTables[0];
      const sample = await generateTableQrDataUrl(first.tableNumber, cleanBase);
      const alreadySynced = existingTables.every(
        (row) => Boolean(row.qrCodeDataUrl) && row.qrPath === `/?table=${encodeURIComponent(row.tableNumber)}`,
      ) && first.qrCodeDataUrl === sample.qrCodeDataUrl;

      if (alreadySynced) {
        lastVerifiedQrBaseUrl = cleanBase;
        return;
      }

      for (const row of existingTables) {
        const { qrCodeDataUrl, qrPath } = await generateTableQrDataUrl(row.tableNumber, cleanBase);
        await db
          .update(restaurantTables)
          .set({ qrCodeDataUrl, qrPath })
          .where(eq(restaurantTables.id, row.id));
      }
      lastVerifiedQrBaseUrl = cleanBase;
    } catch (error) {
      console.error('QR URL sync error:', error);
    } finally {
      qrSyncInFlight = null;
    }
  })();

  return qrSyncInFlight;
}

export async function ensureDatabaseSeeded(baseUrl = ''): Promise<void> {
  if (seedComplete) return;
  if (seedInFlight) return seedInFlight;

  seedInFlight = (async () => {
    try {
      // 1. Roles
      const roleData = [
        { name: 'customer', description: 'Restaurant guest ordering online, scanning QR tables, and booking tables.' },
        { name: 'manager', description: 'Restaurant manager overseeing menu, categories, orders, and reservations per Owner permissions.' },
        { name: 'owner', description: 'Restaurant owner with full control over menu, pricing, branding, staff permissions, tables, and analytics.' },
        { name: 'kitchen', description: 'Kitchen staff preparing live orders and updating preparation stages.' },
      ];
      for (const r of roleData) {
        await db.insert(roles).values(r).onConflictDoNothing({ target: roles.name });
      }

      // Ensure designated owner email has owner role
      const [ownerRoleRow] = await db.select().from(roles).where(eq(roles.name, 'owner')).limit(1);
      await db
        .update(users)
        .set({ role: 'owner', roleId: ownerRoleRow?.id ?? null })
        .where(eq(users.email, 'rajmali992232@gmail.com'));

      // 2. Restaurant Settings
      const [settingsCount] = await db.select({ value: count() }).from(restaurantSettings);
      if (Number(settingsCount?.value ?? 0) === 0) {
        await db.insert(restaurantSettings).values({
          restaurantName: 'Sunflower Restaurant',
          tagline: 'Good Food · Good Mood — Wood-Fired Tandoor & Authentic Maharashtrian Kitchen',
          address: 'Main Road, Karvand Naka, Shirpur, Dhule, Maharashtra 425405',
          phone: '+91 98234 56789',
          email: 'hello@sunflowerrestaurant.in',
          openingHours: '11:00 AM - 11:30 PM Daily',
          taxPercent: 5,
          acceptingOrders: true,
        });
      } else {
        await db
          .update(restaurantSettings)
          .set({ restaurantName: 'Sunflower Restaurant' })
          .where(eq(restaurantSettings.restaurantName, 'TadkaTimes'));
        await db
          .update(restaurantSettings)
          .set({ email: 'hello@sunflowerrestaurant.in' })
          .where(eq(restaurantSettings.email, 'hello@tadkatimes.in'));
      }

      // 3. Categories
      const [catCount] = await db.select({ value: count() }).from(foodCategories);
      if (Number(catCount?.value ?? 0) === 0) {
        await db.insert(foodCategories).values([
          {
            name: 'Tandoori Starters',
            slug: 'tandoori-starters',
            description: 'Charcoal-kissed kebabs and paneer marinated in hand-ground spices.',
            sortOrder: 1,
          },
          {
            name: 'Signature Curries',
            slug: 'signature-curries',
            description: 'Slow-simmered gravies finished with aromatic tempering and fresh cream.',
            sortOrder: 2,
          },
          {
            name: 'Maharashtrian Specials',
            slug: 'maharashtrian-specials',
            description: 'Authentic Khandesh & Kolhapuri regional classics from Shirpur kitchens.',
            sortOrder: 3,
          },
          {
            name: 'Dum Biryani & Rice',
            slug: 'dum-biryani-rice',
            description: 'Long-grain aged basmati sealed in earthen clay handis with saffron.',
            sortOrder: 4,
          },
          {
            name: 'Tandoor Breads',
            slug: 'tandoor-breads',
            description: 'Blistered naan, kulcha, and jowar bhakri baked fresh to order.',
            sortOrder: 5,
          },
          {
            name: 'Beverages & Sweets',
            slug: 'beverages-sweets',
            description: 'Sol kadhi, spiced chaas, mango lassi, and warm gulab jamun.',
            sortOrder: 6,
          },
        ]);
      }

      // 4. Menu Items (referencing our generated imagery + clean SVG fallback for additional items)
      const [itemCount] = await db.select({ value: count() }).from(menuItems);
      if (Number(itemCount?.value ?? 0) === 0) {
        const cats = await db.select().from(foodCategories);
        const catMap = new Map(cats.map((c) => [c.slug, c.id]));

        await db.insert(menuItems).values([
          {
            categoryId: catMap.get('tandoori-starters')!,
            name: 'Charcoal Paneer Tikka',
            description: 'Cottage cheese cubes marinated in hung curd, Kashmiri chilli, and roasted ajwain, charred over live embers with bell peppers and mint chutney.',
            price: 290,
            imageUrl: '/src/assets/images/dish_paneer_tikka_1797097230703.jpg',
            isVeg: true,
            spiceLevel: 'Medium',
            isAvailable: true,
            isFeatured: true,
            isSpecialOffer: true,
            offerLabel: 'Chef Signature',
            discountPercent: 10,
            prepTimeMinutes: 16,
          },
          {
            categoryId: catMap.get('tandoori-starters')!,
            name: 'Sunflower Mixed Tandoori Platter',
            description: 'Sizzling cast-iron platter loaded with chicken tikka, mutton seekh kebab, tandoori drumsticks, charred lemon, and pickled red onions.',
            price: 640,
            imageUrl: '/src/assets/images/dish_tandoori_platter_1797097233438.jpg',
            isVeg: false,
            spiceLevel: 'Spicy',
            isAvailable: true,
            isFeatured: true,
            isSpecialOffer: true,
            offerLabel: '15% Combo Deal',
            discountPercent: 15,
            prepTimeMinutes: 24,
          },
          {
            categoryId: catMap.get('signature-curries')!,
            name: 'Copper Handi Butter Chicken',
            description: 'Charcoal-roasted pulled chicken simmered in velvety heirloom tomato and cashew makhani gravy, finished with kasuri methi and butter.',
            price: 380,
            imageUrl: '/src/assets/images/dish_butter_chicken_1797097232983.jpg',
            isVeg: false,
            spiceLevel: 'Mild',
            isAvailable: true,
            isFeatured: true,
            isSpecialOffer: false,
            offerLabel: '',
            discountPercent: 0,
            prepTimeMinutes: 20,
          },
          {
            categoryId: catMap.get('maharashtrian-specials')!,
            name: 'Shirpur Special Sunflower Thali',
            description: 'Complete regional feast featuring Kolhapuri rassa, Bharli Vangi, Khandesh shev bhaji, two crisp jowar bhakris, jeera rice, koshimbir, and gulab jamun.',
            price: 340,
            imageUrl: '/src/assets/images/dish_kolhapuri_thali_1797097233186.jpg',
            isVeg: true,
            spiceLevel: 'Spicy',
            isAvailable: true,
            isFeatured: true,
            isSpecialOffer: true,
            offerLabel: 'Shirpur Favorite',
            discountPercent: 10,
            prepTimeMinutes: 18,
          },
          {
            categoryId: catMap.get('dum-biryani-rice')!,
            name: 'Earthen Handi Chicken Dum Biryani',
            description: 'Slow-cooked saffron basmati rice layered with spiced bone-in chicken, crisp birista onions, and fresh pudina, served with burhani raita.',
            price: 360,
            imageUrl: '/src/assets/images/dish_dum_biryani_1797097233364.jpg',
            isVeg: false,
            spiceLevel: 'Medium',
            isAvailable: true,
            isFeatured: true,
            isSpecialOffer: false,
            offerLabel: '',
            discountPercent: 0,
            prepTimeMinutes: 22,
          },
          {
            categoryId: catMap.get('signature-curries')!,
            name: 'Khandeshi Sev Bhaji Masala',
            description: 'Authentic Dhule-Shirpur specialty cooked in roasted dry coconut, black masala, and crisp spicy ratlami sev with sizzling garlic tempering.',
            price: 230,
            imageUrl: '/src/assets/images/dish_kolhapuri_thali_1797097233186.jpg',
            isVeg: true,
            spiceLevel: 'Spicy',
            isAvailable: true,
            isFeatured: false,
            isSpecialOffer: false,
            offerLabel: '',
            discountPercent: 0,
            prepTimeMinutes: 14,
          },
          {
            categoryId: catMap.get('signature-curries')!,
            name: 'Smoked Dal Fry Handi',
            description: 'Yellow toor and moong lentils slow-simmered and finished table-side with roasted cumin, dry red chillies, and pure cow ghee.',
            price: 210,
            imageUrl: '',
            isVeg: true,
            spiceLevel: 'Medium',
            isAvailable: true,
            isFeatured: false,
            isSpecialOffer: false,
            offerLabel: '',
            discountPercent: 0,
            prepTimeMinutes: 12,
          },
          {
            categoryId: catMap.get('tandoor-breads')!,
            name: 'Roasted Garlic Butter Naan',
            description: 'Hand-stretched refined flour flatbread baked on tandoor walls, brushed generously with chopped roasted garlic and cultured butter.',
            price: 75,
            imageUrl: '',
            isVeg: true,
            spiceLevel: 'Mild',
            isAvailable: true,
            isFeatured: false,
            isSpecialOffer: false,
            offerLabel: '',
            discountPercent: 0,
            prepTimeMinutes: 8,
          },
          {
            categoryId: catMap.get('tandoor-breads')!,
            name: 'Hand-Patted Jowar Bhakri',
            description: 'Traditional Maharashtrian millet flatbread roasted over open flame until crisp and smoky.',
            price: 45,
            imageUrl: '',
            isVeg: true,
            spiceLevel: 'Mild',
            isAvailable: true,
            isFeatured: false,
            isSpecialOffer: false,
            offerLabel: '',
            discountPercent: 0,
            prepTimeMinutes: 8,
          },
          {
            categoryId: catMap.get('beverages-sweets')!,
            name: 'Kokum Sol Kadhi & Masala Chaas',
            description: 'Chilled coastal kokum and coconut milk digestive infused with green chilli, coriander, and roasted cumin.',
            price: 95,
            imageUrl: '',
            isVeg: true,
            spiceLevel: 'Mild',
            isAvailable: true,
            isFeatured: false,
            isSpecialOffer: false,
            offerLabel: '',
            discountPercent: 0,
            prepTimeMinutes: 5,
          },
          {
            categoryId: catMap.get('beverages-sweets')!,
            name: 'Warm Khoya Gulab Jamun (2 Pcs)',
            description: 'Golden cardamom-scented milk dumplings soaked in warm saffron and rosewater syrup, topped with slivered pistachios.',
            price: 110,
            imageUrl: '',
            isVeg: true,
            spiceLevel: 'Mild',
            isAvailable: true,
            isFeatured: false,
            isSpecialOffer: true,
            offerLabel: 'Sweet Finish',
            discountPercent: 10,
            prepTimeMinutes: 6,
          },
        ]);
      }

      // 5. Reconcile exact 20 Restaurant Tables ("Table 1" through "Table 20") with QR codes
      const tableBlueprint = [
        { tableNumber: 'Table 1', capacity: 2, zone: 'Window Alcove', defaultStatus: 'available' },
        { tableNumber: 'Table 2', capacity: 4, zone: 'Main Dining Hall', defaultStatus: 'occupied' },
        { tableNumber: 'Table 3', capacity: 4, zone: 'Main Dining Hall', defaultStatus: 'available' },
        { tableNumber: 'Table 4', capacity: 6, zone: 'Family Lounge', defaultStatus: 'reserved' },
        { tableNumber: 'Table 5', capacity: 6, zone: 'Family Lounge', defaultStatus: 'available' },
        { tableNumber: 'Table 6', capacity: 8, zone: 'Private Sunflower Pavilion', defaultStatus: 'available' },
        { tableNumber: 'Table 7', capacity: 2, zone: 'Window Alcove', defaultStatus: 'available' },
        { tableNumber: 'Table 8', capacity: 4, zone: 'Main Dining Hall', defaultStatus: 'available' },
        { tableNumber: 'Table 9', capacity: 4, zone: 'Main Dining Hall', defaultStatus: 'available' },
        { tableNumber: 'Table 10', capacity: 4, zone: 'Main Dining Hall', defaultStatus: 'available' },
        { tableNumber: 'Table 11', capacity: 2, zone: 'Garden Patio', defaultStatus: 'available' },
        { tableNumber: 'Table 12', capacity: 4, zone: 'Garden Patio', defaultStatus: 'available' },
        { tableNumber: 'Table 13', capacity: 6, zone: 'Family Lounge', defaultStatus: 'available' },
        { tableNumber: 'Table 14', capacity: 4, zone: 'Main Dining Hall', defaultStatus: 'available' },
        { tableNumber: 'Table 15', capacity: 4, zone: 'Main Dining Hall', defaultStatus: 'available' },
        { tableNumber: 'Table 16', capacity: 6, zone: 'Family Lounge', defaultStatus: 'available' },
        { tableNumber: 'Table 17', capacity: 2, zone: 'Window Alcove', defaultStatus: 'available' },
        { tableNumber: 'Table 18', capacity: 4, zone: 'Garden Patio', defaultStatus: 'available' },
        { tableNumber: 'Table 19', capacity: 8, zone: 'Private Sunflower Pavilion', defaultStatus: 'available' },
        { tableNumber: 'Table 20', capacity: 10, zone: 'Private Sunflower Pavilion', defaultStatus: 'available' },
      ];

      const existingTables = await db.select().from(restaurantTables).orderBy(asc(restaurantTables.id));
      for (let idx = 0; idx < tableBlueprint.length; idx++) {
        const spec = tableBlueprint[idx];
        const byName = existingTables.find((t) => t.tableNumber === spec.tableNumber);
        const legacyRow = !byName && idx < 6 ? existingTables.find((t) => t.tableNumber === `T-0${idx + 1}`) : undefined;
        const targetRow = byName ?? legacyRow;

        if (targetRow) {
          const expectedQrPath = `/?table=${encodeURIComponent(spec.tableNumber)}`;
          const needsRename = targetRow.tableNumber !== spec.tableNumber;
          const needsQr = !targetRow.qrCodeDataUrl || targetRow.qrPath !== expectedQrPath;
          if (needsRename || needsQr) {
            const qr = needsQr
              ? await generateTableQrDataUrl(spec.tableNumber, baseUrl)
              : { qrCodeDataUrl: targetRow.qrCodeDataUrl ?? '', qrPath: targetRow.qrPath ?? expectedQrPath };
            await db
              .update(restaurantTables)
              .set({
                tableNumber: spec.tableNumber,
                capacity: targetRow.capacity || spec.capacity,
                zone: targetRow.zone || spec.zone,
                qrCodeDataUrl: qr.qrCodeDataUrl,
                qrPath: qr.qrPath,
              })
              .where(eq(restaurantTables.id, targetRow.id));
          }
        } else {
          const { qrCodeDataUrl, qrPath } = await generateTableQrDataUrl(spec.tableNumber, baseUrl);
          await db.insert(restaurantTables).values({
            tableNumber: spec.tableNumber,
            capacity: spec.capacity,
            zone: spec.zone,
            status: spec.defaultStatus,
            qrCodeDataUrl,
            qrPath,
          });
        }
      }

      // 6. Special Offers / Promo Codes
      const [offerCount] = await db.select({ value: count() }).from(offers);
      if (Number(offerCount?.value ?? 0) === 0) {
        await db.insert(offers).values([
          {
            code: 'SUNFLOWER15',
            title: 'Shirpur Launch Feast',
            description: 'Flat 15% off on dine-in & online orders above ₹500.',
            discountPercent: 15,
            minOrderAmount: 500,
            isActive: true,
            validUntil: '2026-12-31',
          },
          {
            code: 'FAMILY20',
            title: 'Weekend Family Thali Offer',
            description: '20% off on orders above ₹1,100 across platters and biryanis.',
            discountPercent: 20,
            minOrderAmount: 1100,
            isActive: true,
            validUntil: '2026-12-31',
          },
        ]);
      }

      // 7. Reviews
      const [reviewCount] = await db.select({ value: count() }).from(reviews);
      if (Number(reviewCount?.value ?? 0) === 0) {
        await db.insert(reviews).values([
          {
            customerName: 'Aarav Deshmukh',
            rating: 5,
            comment: 'Best Khandeshi Sev Bhaji and Butter Chicken in Shirpur. Scanning the table QR and tracking our food live made dinner effortless.',
            isFeatured: true,
          },
          {
            customerName: 'Priya Patil',
            rating: 5,
            comment: 'We reserved Table T-04 for our family anniversary. The manager approved our booking within minutes and the Tandoori Platter came out sizzling.',
            isFeatured: true,
          },
          {
            customerName: 'Rohan Kulkarni',
            rating: 4,
            comment: 'Authentic spice balance in the Dum Biryani and super crisp garlic naan. Great ambience near Karvand Naka.',
            isFeatured: true,
          },
        ]);
      }

      // 8. Seed initial active kitchen orders & reservations if completely empty so Kitchen/Manager dashboards are immediately operational
      const [orderCount] = await db.select({ value: count() }).from(orders);
      if (Number(orderCount?.value ?? 0) === 0) {
        const allTables = await db.select().from(restaurantTables);
        const allMenu = await db.select().from(menuItems);
        const t2 = allTables.find((t) => t.tableNumber === 'Table 2' || t.tableNumber === 'T-02') ?? allTables[1] ?? allTables[0];
        const t4 = allTables.find((t) => t.tableNumber === 'Table 4' || t.tableNumber === 'T-04') ?? allTables[3] ?? allTables[1];
        const butterChicken = allMenu.find((m) => m.name.includes('Butter Chicken')) ?? allMenu[0];
        const garlicNaan = allMenu.find((m) => m.name.includes('Garlic Butter Naan')) ?? allMenu[1];
        const paneerTikka = allMenu.find((m) => m.name.includes('Paneer Tikka')) ?? allMenu[0];
        const biryani = allMenu.find((m) => m.name.includes('Biryani')) ?? allMenu[0];

        if (t2 && butterChicken && garlicNaan && paneerTikka && biryani) {
          const [order1] = await db
            .insert(orders)
            .values({
              orderCode: 'SR-1041',
              tableId: t2.id,
              customerName: 'Sanket Chaudhary',
              customerPhone: '+91 98230 11223',
              orderType: 'qr_table',
              status: 'preparing',
              subtotal: 530,
              discountAmount: 0,
              taxAmount: 26.5,
              totalAmount: 556.5,
              specialNotes: 'Less spicy butter chicken, extra mint chutney',
            })
            .returning();

          await db.insert(orderItems).values([
            {
              orderId: order1.id,
              menuItemId: butterChicken.id,
              itemName: butterChicken.name,
              unitPrice: butterChicken.price,
              quantity: 1,
              lineTotal: butterChicken.price,
            },
            {
              orderId: order1.id,
              menuItemId: garlicNaan.id,
              itemName: garlicNaan.name,
              unitPrice: garlicNaan.price,
              quantity: 2,
              lineTotal: garlicNaan.price * 2,
            },
          ]);

          await db.insert(payments).values({
            orderId: order1.id,
            amount: order1.totalAmount,
            method: 'upi',
            status: 'paid',
            transactionRef: 'UPI-SR1041-8891',
          });

          const [order2] = await db
            .insert(orders)
            .values({
              orderCode: 'SR-1042',
              tableId: null,
              customerName: 'Neha Sonawane',
              customerPhone: '+91 97654 22110',
              orderType: 'takeaway',
              status: 'pending',
              subtotal: 650,
              discountAmount: 0,
              taxAmount: 32.5,
              totalAmount: 682.5,
              specialNotes: 'Pack raita separately',
            })
            .returning();

          await db.insert(orderItems).values([
            {
              orderId: order2.id,
              menuItemId: paneerTikka.id,
              itemName: paneerTikka.name,
              unitPrice: paneerTikka.price,
              quantity: 1,
              lineTotal: paneerTikka.price,
            },
            {
              orderId: order2.id,
              menuItemId: biryani.id,
              itemName: biryani.name,
              unitPrice: biryani.price,
              quantity: 1,
              lineTotal: biryani.price,
            },
          ]);

          await db.insert(payments).values({
            orderId: order2.id,
            amount: order2.totalAmount,
            method: 'pay_at_table',
            status: 'pending',
            transactionRef: 'COD-SR1042',
          });
        }

        if (t4) {
          const today = new Date().toISOString().slice(0, 10);
          await db.insert(reservations).values([
            {
              reservationCode: 'RES-501',
              tableId: t4.id,
              customerName: 'Vikram Mahajan',
              customerEmail: 'vikram.mahajan@example.com',
              customerPhone: '+91 94221 55443',
              reservationDate: today,
              reservationTime: '20:00',
              guestsCount: 5,
              status: 'accepted',
              specialRequests: 'Birthday dinner setup',
            },
            {
              reservationCode: 'RES-502',
              tableId: allTables[2]?.id ?? t4.id,
              customerName: 'Komal Borse',
              customerEmail: 'komal.borse@example.com',
              customerPhone: '+91 99210 77889',
              reservationDate: today,
              reservationTime: '21:00',
              guestsCount: 4,
              status: 'pending',
              specialRequests: 'Quiet corner seating preferred',
            },
          ]);
        }

        await db.insert(notifications).values([
          {
            targetRole: 'kitchen',
            title: 'New Order SR-1042',
            message: 'Takeaway order from Neha Sonawane (2 items) is awaiting preparation.',
            type: 'order',
          },
          {
            targetRole: 'manager',
            title: 'Pending Table Reservation RES-502',
            message: 'Komal Borse requested Table T-03 for 4 guests tonight at 21:00.',
            type: 'reservation',
          },
        ]);
      }

      // 9. Ensure every order has an invoice and initial payment_transaction record
      const allOrdersForInv = await db.select().from(orders).orderBy(asc(orders.id));
      if (allOrdersForInv.length > 0) {
        const existingInvoices = await db.select().from(invoices);
        const invoicedOrderIds = new Set(existingInvoices.map((i) => i.orderId));
        const allPayments = await db.select().from(payments);
        const paymentByOrderId = new Map(allPayments.map((p) => [p.orderId, p]));
        const allTables = await db.select().from(restaurantTables);
        const tableMap = new Map(allTables.map((t) => [t.id, t]));
        const [settingsRow] = await db.select().from(restaurantSettings).limit(1);
        const taxPct = settingsRow?.taxPercent ?? 5;

        for (const ord of allOrdersForInv) {
          if (invoicedOrderIds.has(ord.id)) continue;
          const pay = paymentByOrderId.get(ord.id);
          const issuedDate = ord.createdAt ?? new Date();
          const dateStamp = issuedDate.toISOString().slice(0, 10).replace(/-/g, '');
          const invoiceNumber = `INV-${dateStamp}-${String(ord.id).padStart(4, '0')}`;
          const [inv] = await db
            .insert(invoices)
            .values({
              invoiceNumber,
              orderId: ord.id,
              paymentId: pay?.id ?? null,
              userId: ord.userId,
              accessToken: crypto.randomBytes(24).toString('hex'),
              customerName: ord.customerName,
              customerPhone: ord.customerPhone ?? '',
              tableNumber: ord.tableId ? tableMap.get(ord.tableId)?.tableNumber ?? '' : '',
              subtotal: ord.subtotal,
              discountAmount: ord.discountAmount,
              taxPercent: taxPct,
              taxAmount: ord.taxAmount,
              totalAmount: ord.totalAmount,
              paymentMethod: pay?.method ?? 'cash',
              paymentStatus: pay?.status ?? 'pending',
              transactionRef: pay?.transactionRef ?? '',
              issuedAt: issuedDate,
            })
            .onConflictDoNothing({ target: invoices.orderId })
            .returning();

          if (inv && pay) {
            await db
              .insert(paymentTransactions)
              .values({
                paymentId: pay.id,
                orderId: ord.id,
                gateway: pay.gateway || 'internal',
                method: pay.method,
                amount: pay.amount,
                currency: 'INR',
                status: pay.status === 'paid' ? 'succeeded' : 'pending',
                idempotencyKey: `seed-${ord.id}-${pay.id}`,
              })
              .onConflictDoNothing({ target: paymentTransactions.idempotencyKey });
          }
        }
      }

      seedComplete = true;
    } catch (error) {
      console.error('Database seed error:', error);
      seedInFlight = null;
      throw error;
    }
  })();

  return seedInFlight;
}
