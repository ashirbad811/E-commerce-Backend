const express = require("express");
const router = express.Router();
const db = require("../config/db");

// Middleware to check admin
const checkAdmin = (req, res, next) => {
  if (!req.cookies?.auth_token) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  // Verify the token contains admin role (simplified - in production use JWT)
  // For now, we'll check the user's role from database
  const token = req.cookies.auth_token;
  try {
    const decoded = JSON.parse(Buffer.from(token, "base64").toString());
    if (decoded.role !== "admin") {
      return res.status(403).json({ message: "Admin access required" });
    }
    req.user = decoded;
    next();
  } catch (error) {
    return res.status(401).json({ message: "Invalid token" });
  }
};

// Get all categories (public)
router.get("/", async (req, res) => {
  try {
    const query = "SELECT * FROM categories ORDER BY name ASC";
    const [results] = await db.query(query);
    res.json(results);
  } catch (error) {
    console.error("Error fetching categories:", error);
    res.status(500).json({ message: "Error fetching categories" });
  }
});

// Get single category
router.get("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const query = "SELECT * FROM categories WHERE id = ?";
    const [results] = await db.query(query, [id]);
    if (results.length === 0) {
      return res.status(404).json({ message: "Category not found" });
    }
    res.json(results[0]);
  } catch (error) {
    console.error("Error fetching category:", error);
    res.status(500).json({ message: "Error fetching category" });
  }
});

// Create category (admin only)
router.post("/", checkAdmin, async (req, res) => {
  try {
    const { name, description, icon, image_url } = req.body;

    if (!name) {
      return res.status(400).json({ message: "Category name is required" });
    }

    const query =
      "INSERT INTO categories (name, description, icon, image_url) VALUES (?, ?, ?, ?)";
    const [result] = await db.query(query, [
      name,
      description || null,
      icon || null,
      image_url || null,
    ]);

    res.status(201).json({
      id: result.insertId,
      name,
      description,
      icon,
      image_url,
      message: "Category created successfully",
    });
  } catch (error) {
    console.error("Error creating category:", error);
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(400).json({ message: "Category already exists" });
    }
    res.status(500).json({ message: "Error creating category" });
  }
});

// Update category (admin only)
router.put("/:id", checkAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, description, icon, image_url } = req.body;

    if (!name) {
      return res.status(400).json({ message: "Category name is required" });
    }

    const query =
      "UPDATE categories SET name = ?, description = ?, icon = ?, image_url = ? WHERE id = ?";
    await db.query(query, [
      name,
      description || null,
      icon || null,
      image_url || null,
      id,
    ]);

    res.json({ message: "Category updated successfully" });
  } catch (error) {
    console.error("Error updating category:", error);
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(400).json({ message: "Category name already exists" });
    }
    res.status(500).json({ message: "Error updating category" });
  }
});

// Delete category (admin only)
router.delete("/:id", checkAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    // Check if category has products
    const checkQuery =
      "SELECT COUNT(*) as count FROM products WHERE category_id = ?";
    const [results] = await db.query(checkQuery, [id]);

    if (results[0].count > 0) {
      return res.status(400).json({
        message: "Cannot delete category with products. Delete products first.",
      });
    }

    const deleteQuery = "DELETE FROM categories WHERE id = ?";
    const [result] = await db.query(deleteQuery, [id]);

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "Category not found" });
    }
    res.json({ message: "Category deleted successfully" });
  } catch (error) {
    console.error("Error deleting category:", error);
    res.status(500).json({ message: "Error deleting category" });
  }
});

module.exports = router;
