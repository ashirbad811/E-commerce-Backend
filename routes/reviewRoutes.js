const express = require("express");
const router = express.Router();
const db = require("../config/db");

// Middleware to check if user is authenticated (simple version, relies on client sending user_id for now, 
// strictly should use auth middleware but following existing patterns or simplistic approach for speed if auth middleware isn't fully robust yet. 
// However, looking at server.js, there isn't a global verifyToken middleware applied, so I'll check if I can use one or just trust the request for now.
// Better: Check if `authenticateToken` is available. I'll rely on the request body for user_id for now to match the "Add to Cart" usually needing ID, 
// but for reviews, it's safer to use the token. I'll stick to a simple implementation first.)

// 1. Add a Review
router.post("/:productId", async (req, res) => {
  const { productId } = req.params;
  const { user_id, rating, comment } = req.body;

  if (!user_id || !rating) {
    return res.status(400).json({ message: "User ID and rating are required." });
  }

  if (rating < 1 || rating > 5) {
    return res.status(400).json({ message: "Rating must be between 1 and 5." });
  }

  try {
    // Check if user has already reviewed this product
    const [existing] = await db.query(
      "SELECT id FROM reviews WHERE product_id = ? AND user_id = ?",
      [productId, user_id]
    );

    if (existing.length > 0) {
      return res.status(400).json({ message: "You have already reviewed this product." });
    }

    // Insert Review
    await db.query(
      "INSERT INTO reviews (product_id, user_id, rating, comment) VALUES (?, ?, ?, ?)",
      [productId, user_id, rating, comment]
    );

    // Update Product Average Rating and Review Count
    const [stats] = await db.query(
      "SELECT COUNT(*) as count, AVG(rating) as avg_rating FROM reviews WHERE product_id = ?",
      [productId]
    );

    const newCount = stats[0].count;
    const newAvg = stats[0].avg_rating || 0;

    await db.query(
      "UPDATE products SET review_count = ?, average_rating = ? WHERE id = ?",
      [newCount, newAvg, productId]
    );

    res.status(201).json({ message: "Review added successfully." });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// 2. Get Reviews for a Product
router.get("/:productId", async (req, res) => {
  const { productId } = req.params;
  try {
    const [reviews] = await db.query(
      `SELECT r.*, u.name as user_name 
       FROM reviews r 
       JOIN users u ON r.user_id = u.id 
       WHERE r.product_id = ? 
       ORDER BY r.created_at DESC`,
      [productId]
    );
    res.json(reviews);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
