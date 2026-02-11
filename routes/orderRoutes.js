const express = require("express");
const router = express.Router();
const db = require("../config/db");
const authMiddleware = require("../middleware/authMiddleware");

// Use the shared authMiddleware
const verifyToken = authMiddleware;

// 1. Create Order (with address)
router.post("/", verifyToken, async (req, res) => {
  const {
    addressId,
    items,
    totalAmount,
    paymentMethod = "cod",
    notes = "",
  } = req.body;

  if (!addressId || !items || items.length === 0 || !totalAmount) {
    return res.status(400).json({ message: "Missing required fields" });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    // Create order
    const [orderResult] = await conn.query(
      `INSERT INTO orders (user_id, address_id, total_amount, payment_method, status, notes) 
       VALUES (?, ?, ?, ?, 'pending', ?)`,
      [req.user.id, addressId, totalAmount, paymentMethod, notes],
    );

    const orderId = orderResult.insertId;

    // Add order items
    for (const item of items) {
      await conn.query(
        `INSERT INTO order_items (order_id, product_id, quantity, price) 
         VALUES (?, ?, ?, ?)`,
        [orderId, item.productId, item.quantity, item.price],
      );

      // Update product stock and sales count
      await conn.query(
        `UPDATE products SET stock = stock - ?, sales_count = sales_count + ? WHERE id = ?`,
        [item.quantity, item.quantity, item.productId],
      );
    }

    await conn.commit();
    res.status(201).json({ message: "Order created successfully", orderId });
  } catch (err) {
    await conn.rollback();
    console.error(err);
    res.status(500).json({ error: err.message });
  } finally {
    conn.release();
  }
});

// 2. Get User Orders
router.get("/", verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const [orders] = await db.query(
      `SELECT o.*, a.address_line1, a.city, a.zip_code 
       FROM orders o 
       JOIN addresses a ON o.address_id = a.id 
       WHERE o.user_id = ? 
       ORDER BY o.created_at DESC`,
      [userId],
    );
    res.json(orders);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2.5 Get Purchased Items (for reviews)
router.get("/purchased-items", verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;
    // Get all products from delivered orders
    const [items] = await db.query(
      `SELECT DISTINCT p.id, p.name, p.image_url, p.price, o.created_at as purchase_date,
       (SELECT COUNT(*) FROM reviews r WHERE r.product_id = p.id AND r.user_id = ?) as has_reviewed
       FROM order_items oi
       JOIN orders o ON oi.order_id = o.id
       JOIN products p ON oi.product_id = p.id
       WHERE o.user_id = ? AND o.status = 'delivered'
       ORDER BY o.created_at DESC`,
      [userId, userId]
    );
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Get Order Details (with items)
router.get("/:id", verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const [orders] = await db.query(
      `SELECT o.*, a.* FROM orders o 
       JOIN addresses a ON o.address_id = a.id 
       WHERE o.id = ? AND o.user_id = ?`,
      [req.params.id, userId],
    );

    if (orders.length === 0) {
      return res.status(404).json({ message: "Order not found" });
    }

    const [items] = await db.query(
      `SELECT oi.*, p.name, p.image_url FROM order_items oi 
       JOIN products p ON oi.product_id = p.id 
       WHERE oi.order_id = ?`,
      [req.params.id],
    );

    res.json({ ...orders[0], items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
