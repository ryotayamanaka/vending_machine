/**
 * 自動販売機エミュレーター サーバー
 *
 * 商品管理、在庫管理、購入処理、サイネージ表示を提供するREST APIサーバー
 */

const express = require("express");

const app = express();
app.use(express.json());

// 商品マスタデータ
const PRODUCTS = [
  {
    id: "cola",
    name: "コーラ",
    price: 150,
    category: "soft_drink",
    description: "定番の炭酸飲料",
  },
  {
    id: "water",
    name: "ミネラルウォーター",
    price: 120,
    category: "water",
    description: "天然水",
  },
  {
    id: "coffee",
    name: "缶コーヒー",
    price: 130,
    category: "coffee",
    description: "ブラックコーヒー",
  },
  {
    id: "green_tea",
    name: "緑茶",
    price: 140,
    category: "tea",
    description: "国産茶葉使用",
  },
  {
    id: "orange_juice",
    name: "オレンジジュース",
    price: 160,
    category: "juice",
    description: "100%果汁",
  },
  {
    id: "sports_drink",
    name: "スポーツドリンク",
    price: 150,
    category: "soft_drink",
    description: "水分補給に最適",
  },
  {
    id: "milk_tea",
    name: "ミルクティー",
    price: 150,
    category: "tea",
    description: "まろやかな味わい",
  },
  {
    id: "energy_drink",
    name: "エナジードリンク",
    price: 200,
    category: "energy",
    description: "カフェイン配合",
  },
];

// 在庫データ（初期値）
const inventory = new Map();
PRODUCTS.forEach((product) => {
  inventory.set(product.id, {
    stock: 10,
    maxStock: 20,
    lastRestocked: new Date().toISOString(),
  });
});

// 購入履歴
const purchaseHistory = [];

// 現在のサイネージコンテンツ
let currentSignageContent = null;

// ヘルスチェック
app.get("/health", (req, res) => {
  res.json({
    status: "healthy",
    server: "vending-machine",
    version: "1.0.0",
    productsCount: PRODUCTS.length,
    totalInventory: Array.from(inventory.values()).reduce(
      (sum, inv) => sum + inv.stock,
      0
    ),
  });
});

// 商品一覧取得
app.get("/api/products", (req, res) => {
  const { category } = req.query;

  let products = PRODUCTS.map((product) => {
    const inv = inventory.get(product.id);
    return {
      ...product,
      stock: inv.stock,
      available: inv.stock > 0,
    };
  });

  if (category) {
    products = products.filter((p) => p.category === category);
  }

  res.json({
    products,
    categories: [...new Set(PRODUCTS.map((p) => p.category))],
  });
});

// 商品詳細取得
app.get("/api/products/:productId", (req, res) => {
  const { productId } = req.params;
  const product = PRODUCTS.find((p) => p.id === productId);

  if (!product) {
    return res.status(404).json({ error: "商品が見つかりません" });
  }

  const inv = inventory.get(productId);
  res.json({
    ...product,
    stock: inv.stock,
    maxStock: inv.maxStock,
    available: inv.stock > 0,
    lastRestocked: inv.lastRestocked,
  });
});

// 在庫情報取得
app.get("/api/inventory", (req, res) => {
  const inventoryData = PRODUCTS.map((product) => {
    const inv = inventory.get(product.id);
    return {
      productId: product.id,
      productName: product.name,
      stock: inv.stock,
      maxStock: inv.maxStock,
      stockPercentage: Math.round((inv.stock / inv.maxStock) * 100),
      needsRestock: inv.stock <= 3,
      lastRestocked: inv.lastRestocked,
    };
  });

  const summary = {
    totalProducts: PRODUCTS.length,
    totalStock: inventoryData.reduce((sum, item) => sum + item.stock, 0),
    lowStockItems: inventoryData.filter((item) => item.needsRestock).length,
    outOfStockItems: inventoryData.filter((item) => item.stock === 0).length,
  };

  res.json({
    inventory: inventoryData,
    summary,
  });
});

// 商品購入
app.post("/api/purchase", (req, res) => {
  const { productId, quantity = 1 } = req.body;

  if (!productId) {
    return res.status(400).json({ error: "商品IDが指定されていません" });
  }

  const product = PRODUCTS.find((p) => p.id === productId);
  if (!product) {
    return res.status(404).json({ error: "商品が見つかりません" });
  }

  const inv = inventory.get(productId);
  if (inv.stock < quantity) {
    return res.status(400).json({
      error: "在庫が不足しています",
      requested: quantity,
      available: inv.stock,
    });
  }

  // 在庫を減らす
  inv.stock -= quantity;
  inventory.set(productId, inv);

  // 購入履歴を記録
  const purchase = {
    id: `PUR-${Date.now()}`,
    productId,
    productName: product.name,
    quantity,
    unitPrice: product.price,
    totalPrice: product.price * quantity,
    purchasedAt: new Date().toISOString(),
  };
  purchaseHistory.push(purchase);

  console.log(`[VENDING] 購入: ${product.name} x${quantity} = ¥${purchase.totalPrice}`);

  res.json({
    success: true,
    purchase,
    remainingStock: inv.stock,
    message: `${product.name}を${quantity}本購入しました`,
  });
});

// 在庫補充（管理用）
app.post("/api/restock", (req, res) => {
  const { productId, quantity } = req.body;

  if (!productId) {
    return res.status(400).json({ error: "商品IDが指定されていません" });
  }

  const product = PRODUCTS.find((p) => p.id === productId);
  if (!product) {
    return res.status(404).json({ error: "商品が見つかりません" });
  }

  const inv = inventory.get(productId);
  const addQuantity = quantity || inv.maxStock - inv.stock;
  const newStock = Math.min(inv.stock + addQuantity, inv.maxStock);
  const actualAdded = newStock - inv.stock;

  inv.stock = newStock;
  inv.lastRestocked = new Date().toISOString();
  inventory.set(productId, inv);

  console.log(`[VENDING] 補充: ${product.name} +${actualAdded} (在庫: ${newStock})`);

  res.json({
    success: true,
    productId,
    productName: product.name,
    added: actualAdded,
    newStock,
    maxStock: inv.maxStock,
    message: `${product.name}を${actualAdded}本補充しました`,
  });
});

// 購入履歴取得
app.get("/api/purchases", (req, res) => {
  const { limit = 10 } = req.query;
  const recent = purchaseHistory.slice(-parseInt(limit)).reverse();

  const totalSales = purchaseHistory.reduce((sum, p) => sum + p.totalPrice, 0);
  const totalItems = purchaseHistory.reduce((sum, p) => sum + p.quantity, 0);

  res.json({
    purchases: recent,
    summary: {
      totalPurchases: purchaseHistory.length,
      totalItems,
      totalSales,
    },
  });
});

// サイネージコンテンツ配信
app.post("/api/signage/push", (req, res) => {
  const { content } = req.body;

  if (!content) {
    return res.status(400).json({ error: "コンテンツが指定されていません" });
  }

  currentSignageContent = {
    content,
    pushedAt: new Date().toISOString(),
  };

  console.log(`[VENDING] サイネージ更新: ${content.substring(0, 50)}...`);

  res.json({
    success: true,
    message: "サイネージコンテンツを更新しました",
    pushedAt: currentSignageContent.pushedAt,
  });
});

// サイネージコンテンツ取得
app.get("/api/signage", (req, res) => {
  if (!currentSignageContent) {
    return res.status(404).json({
      error: "サイネージコンテンツが設定されていません",
    });
  }

  res.json(currentSignageContent);
});

// サーバー起動
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log("=".repeat(60));
  console.log("[VENDING] 自動販売機エミュレーター 起動");
  console.log(`[VENDING] ポート: ${PORT}`);
  console.log(`[VENDING] REST API: http://localhost:${PORT}/api`);
  console.log(`[VENDING] 商品数: ${PRODUCTS.length}`);
  console.log("=".repeat(60));
});
