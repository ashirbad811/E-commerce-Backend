const express = require("express");
const router = express.Router();
const db = require("../config/db");
const authMiddleware = require("../middleware/authMiddleware");

// Use the shared authMiddleware
const verifyToken = authMiddleware;

// 1. Get All User Addresses
router.get("/", verifyToken, async (req, res) => {
  try {
    const [addresses] = await db.query(
      `SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, created_at DESC`,
      [req.user.id],
    );
    res.json(addresses);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Add New Address
router.post("/", verifyToken, async (req, res) => {
  const {
    address_line1,
    address_line2,
    city,
    state,
    country,
    zip_code,
    phone,
    is_default,
  } = req.body;

  if (!address_line1 || !city || !country || !zip_code) {
    return res.status(400).json({ message: "Missing required fields" });
  }

  try {
    // If setting as default, unset other defaults
    if (is_default) {
      await db.query(
        `UPDATE addresses SET is_default = FALSE WHERE user_id = ?`,
        [req.user.id],
      );
    }

    const [result] = await db.query(
      `INSERT INTO addresses (user_id, address_line1, address_line2, city, state, country, zip_code, phone, is_default) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.user.id,
        address_line1,
        address_line2,
        city,
        state,
        country,
        zip_code,
        phone,
        is_default || false,
      ],
    );

    res.status(201).json({
      message: "Address added successfully",
      addressId: result.insertId,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Update Address
router.put("/:id", verifyToken, async (req, res) => {
  const {
    address_line1,
    address_line2,
    city,
    state,
    country,
    zip_code,
    phone,
    is_default,
  } = req.body;

  try {
    const [address] = await db.query(
      `SELECT user_id FROM addresses WHERE id = ?`,
      [req.params.id],
    );

    if (address.length === 0 || address[0].user_id !== req.user.id) {
      return res.status(403).json({ message: "Not authorized" });
    }

    if (is_default) {
      await db.query(
        `UPDATE addresses SET is_default = FALSE WHERE user_id = ?`,
        [req.user.id],
      );
    }

    await db.query(
      `UPDATE addresses SET address_line1 = ?, address_line2 = ?, city = ?, state = ?, country = ?, zip_code = ?, phone = ?, is_default = ? 
       WHERE id = ?`,
      [
        address_line1,
        address_line2,
        city,
        state,
        country,
        zip_code,
        phone,
        is_default || false,
        req.params.id,
      ],
    );

    res.json({ message: "Address updated successfully" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Delete Address
router.delete("/:id", verifyToken, async (req, res) => {
  try {
    const [address] = await db.query(
      `SELECT user_id FROM addresses WHERE id = ?`,
      [req.params.id],
    );

    if (address.length === 0 || address[0].user_id !== req.user.id) {
      return res.status(403).json({ message: "Not authorized" });
    }

    await db.query(`DELETE FROM addresses WHERE id = ?`, [req.params.id]);
    res.json({ message: "Address deleted successfully" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
