const express = require("express");
const router = express.Router();
const db = require("../config/db");
const upload = require("../middleware/uploadMiddleware");
const path = require("path");
const fs = require("fs");

// 1. Get All Products (with optional category filter and images)
router.get("/", async (req, res) => {
  try {
    const { category_id, search, sort } = req.query;
    let query =
      "SELECT p.*, c.name as category_name FROM products p LEFT JOIN categories c ON p.category_id = c.id WHERE 1=1";
    const params = [];

    if (category_id) {
      query += " AND p.category_id = ?";
      params.push(category_id);
    }

    if (search) {
      query += " AND (p.name LIKE ? OR p.description LIKE ?)";
      params.push(`%${search}%`, `%${search}%`);
    }

    switch (sort) {
      case "price_asc":
        query += " ORDER BY p.price ASC";
        break;
      case "price_desc":
        query += " ORDER BY p.price DESC";
        break;
      case "sales":
        query += " ORDER BY p.sales_count DESC";
        break;
      case "rating":
        query += " ORDER BY p.average_rating DESC";
        break;
      default:
        query += " ORDER BY p.created_at DESC";
    }

    const [products] = await db.query(query, params);

    // Get images for each product
    for (let product of products) {
      const [images] = await db.query(
        "SELECT id, image_url, alt_text, is_primary FROM product_images WHERE product_id = ? ORDER BY is_primary DESC",
        [product.id],
      );
      product.images = images || [];
    }

    res.json(products);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Get Single Product with images
router.get("/:id", async (req, res) => {
  try {
    const [product] = await db.query(
      "SELECT p.*, c.name as category_name FROM products p LEFT JOIN categories c ON p.category_id = c.id WHERE p.id = ?",
      [req.params.id],
    );
    if (product.length === 0)
      return res.status(404).json({ message: "Product not found" });

    const [images] = await db.query(
      "SELECT id, image_url, alt_text, is_primary FROM product_images WHERE product_id = ? ORDER BY is_primary DESC",
      [req.params.id],
    );

    product[0].images = images || [];
    res.json(product[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Add New Product (POST Route with file upload support)
router.post("/", upload.array("files", 10), async (req, res) => {
  const {
    name,
    description,
    price,
    category_id,
    size,
    color,
    stock,
    images = [], // Array of image URLs
  } = req.body;

  // Validation
  if (!name || !price || !stock || !category_id) {
    return res
      .status(400)
      .json({ message: "Please provide name, price, stock, and category_id." });
  }

  try {
    // Insert product
    const sql = `
      INSERT INTO products (name, description, price, category_id, size, color, stock) 
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `;

    const [result] = await db.query(sql, [
      name,
      description || "",
      price,
      category_id,
      size || "",
      color || "",
      stock,
    ]);

    const productId = result.insertId;

    // Process uploaded files
    const uploadedImages = req.files
      ? req.files.map((file) => ({
        url: `/uploads/products/${file.filename}`,
        isFile: true,
      }))
      : [];

    // Parse URL images from body
    let parsedImages = [];
    try {
      parsedImages =
        typeof images === "string"
          ? JSON.parse(images)
          : Array.isArray(images)
            ? images
            : [];
    } catch (e) {
      parsedImages = Array.isArray(images) ? images : [];
    }

    // Combine uploaded files and URL images
    const allImages = [
      ...uploadedImages,
      ...parsedImages.filter((img) => typeof img === "string" && img.trim()),
    ];

    // Insert images if provided
    if (allImages.length > 0) {
      for (let i = 0; i < allImages.length; i++) {
        const imageUrl =
          typeof allImages[i] === "string" ? allImages[i] : allImages[i].url;
        if (imageUrl && imageUrl.trim()) {
          await db.query(
            "INSERT INTO product_images (product_id, image_url, is_primary) VALUES (?, ?, ?)",
            [productId, imageUrl.trim(), i === 0 ? true : false],
          );
        }
      }
    }

    res.status(201).json({
      message: "Product created successfully",
      productId,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// 4. Update Product with Multiple Images
router.put("/:id", upload.array("files", 10), async (req, res) => {
  const { id } = req.params;
  const { name, description, price, category_id, size, color, stock, images } =
    req.body;

  if (!name || !price || !stock || !category_id) {
    if (req.files) {
      req.files.forEach((file) => {
        const fs = require("fs");
        if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
      });
    }
    return res.status(400).json({ message: "Missing required fields" });
  }

  try {
    const [product] = await db.query("SELECT * FROM products WHERE id = ?", [
      id,
    ]);

    if (product.length === 0) {
      if (req.files) {
        req.files.forEach((file) => {
          const fs = require("fs");
          if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
        });
      }
      return res.status(404).json({ message: "Product not found" });
    }

    // Update product details
    let imageUrl = product[0].image_url;
    if (req.files && req.files.length > 0) {
      imageUrl = `/uploads/products/${req.files[0].filename}`;
    }

    const sql = `
      UPDATE products 
      SET name = ?, description = ?, price = ?, category_id = ?, size = ?, color = ?, stock = ?, image_url = ?
      WHERE id = ?
    `;

    await db.query(sql, [
      name,
      description || "",
      price,
      category_id,
      size || "",
      color || "",
      stock,
      imageUrl,
      id,
    ]);

    // Delete old images if new ones are uploaded
    if (req.files && req.files.length > 0) {
      const [oldImages] = await db.query(
        `SELECT image_url FROM product_images WHERE product_id = ?`,
        [id],
      );

      // Delete old image files
      const fs = require("fs");
      oldImages.forEach((img) => {
        const oldPath = path.join(__dirname, "..", img.image_url);
        if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
      });

      // Delete database records
      await db.query(`DELETE FROM product_images WHERE product_id = ?`, [id]);

      // Insert new uploaded file images
      for (let i = 0; i < req.files.length; i++) {
        const imageUrl = `/uploads/products/${req.files[i].filename}`;
        const isPrimary = i === 0 ? true : false;
        await db.query(
          `INSERT INTO product_images (product_id, image_url, is_primary) VALUES (?, ?, ?)`,
          [id, imageUrl, isPrimary],
        );
      }
    }

    // Add URL-based images if provided
    if (images) {
      try {
        const imageUrls = JSON.parse(images);
        if (Array.isArray(imageUrls) && imageUrls.length > 0) {
          for (const imageUrl of imageUrls) {
            if (imageUrl.trim()) {
              await db.query(
                `INSERT INTO product_images (product_id, image_url) VALUES (?, ?)`,
                [id, imageUrl],
              );
            }
          }
        }
      } catch (e) {
        console.log("No URL images provided");
      }
    }

    res.json({ message: "Product updated successfully with images" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 5. Delete Product
router.delete("/:id", async (req, res) => {
  const { id } = req.params;

  try {
    // Delete images first (foreign key constraint)
    await db.query("DELETE FROM product_images WHERE product_id = ?", [id]);

    // Then delete product
    const [result] = await db.query("DELETE FROM products WHERE id = ?", [id]);

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "Product not found" });
    }

    res.json({ message: "Product deleted successfully" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
