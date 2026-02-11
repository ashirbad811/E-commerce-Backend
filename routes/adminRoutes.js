const express = require("express");
const router = express.Router();
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const db = require("../config/db");
const authMiddleware = require("../middleware/authMiddleware");
const { v4: uuidv4 } = require("uuid");

// Middleware to verify token and admin role
const verifyToken = authMiddleware;

const adminOnly = (req, res, next) => {
  if (req.user.role !== "admin") {
    return res.status(403).json({ message: "Admin access required" });
  }
  next();
};

// Configure multer for file uploads
const uploadDir = path.join(__dirname, "../uploads/products");
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueName = `${uuidv4()}${path.extname(file.originalname)}`;
    cb(null, uniqueName);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
  fileFilter: (req, file, cb) => {
    const allowedTypes = /jpeg|jpg|png|gif|webp/;
    const extname = allowedTypes.test(
      path.extname(file.originalname).toLowerCase(),
    );
    const mimetype = allowedTypes.test(file.mimetype);
    if (mimetype && extname) {
      return cb(null, true);
    } else {
      cb(new Error("Only image files are allowed"));
    }
  },
});

// ============ PRODUCT MANAGEMENT ============

// 1. Get All Products (with filters)
router.get("/products", verifyToken, adminOnly, async (req, res) => {
  try {
    const [products] = await db.query(
      `SELECT id, name, description, price, size, color, stock, image_url, created_at 
       FROM products ORDER BY created_at DESC`,
    );
    res.json(products);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Add Product with Multiple Image Upload
router.post(
  "/products",
  verifyToken,
  adminOnly,
  upload.array("files", 10), // Allow up to 10 files
  async (req, res) => {
    const {
      name,
      description,
      price,
      category_id,
      size,
      color,
      stock,
      images,
    } = req.body;

    if (!name || !price || !stock || !category_id) {
      if (req.files) {
        req.files.forEach((file) => {
          if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
        });
      }
      return res.status(400).json({ message: "Missing required fields" });
    }

    try {
      // Insert product
      const [result] = await db.query(
        `INSERT INTO products (name, description, price, category_id, size, color, stock, image_url) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          name,
          description || "",
          price,
          category_id,
          size || "",
          color || "",
          stock,
          req.files && req.files.length > 0
            ? `/uploads/products/${req.files[0].filename}`
            : null,
        ],
      );

      const productId = result.insertId;

      // Insert images from URL array
      if (images) {
        try {
          const imageUrls = JSON.parse(images);
          if (Array.isArray(imageUrls) && imageUrls.length > 0) {
            for (const imageUrl of imageUrls) {
              if (imageUrl.trim()) {
                await db.query(
                  `INSERT INTO product_images (product_id, image_url) VALUES (?, ?)`,
                  [productId, imageUrl],
                );
              }
            }
          }
        } catch (e) {
          console.log("No URL images provided");
        }
      }

      // Insert uploaded file images
      if (req.files && req.files.length > 0) {
        for (let i = 0; i < req.files.length; i++) {
          const imageUrl = `/uploads/products/${req.files[i].filename}`;
          const isPrimary = i === 0 ? true : false;
          await db.query(
            `INSERT INTO product_images (product_id, image_url, is_primary) VALUES (?, ?, ?)`,
            [productId, imageUrl, isPrimary],
          );
        }
      }

      res.status(201).json({
        message: "Product created successfully with images",
        productId: productId,
      });
    } catch (err) {
      if (req.files) {
        req.files.forEach((file) => {
          if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
        });
      }
      console.error(err);
      res.status(500).json({ error: err.message });
    }
  },
);

// 3. Update Product with Multiple Images
router.put(
  "/products/:id",
  verifyToken,
  adminOnly,
  upload.array("files", 10),
  async (req, res) => {
    const {
      name,
      description,
      price,
      category_id,
      size,
      color,
      stock,
      images,
    } = req.body;
    const productId = req.params.id;

    if (!name || !price || !stock || !category_id) {
      if (req.files) {
        req.files.forEach((file) => {
          if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
        });
      }
      return res.status(400).json({ message: "Missing required fields" });
    }

    try {
      const [product] = await db.query(`SELECT * FROM products WHERE id = ?`, [
        productId,
      ]);

      if (product.length === 0) {
        if (req.files) {
          req.files.forEach((file) => {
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

      await db.query(
        `UPDATE products SET name = ?, description = ?, price = ?, category_id = ?, size = ?, color = ?, stock = ?, image_url = ? 
       WHERE id = ?`,
        [
          name,
          description || "",
          price,
          category_id,
          size || "",
          color || "",
          stock,
          imageUrl,
          productId,
        ],
      );

      // Delete old images if new ones are uploaded
      if (req.files && req.files.length > 0) {
        const [oldImages] = await db.query(
          `SELECT image_url FROM product_images WHERE product_id = ?`,
          [productId],
        );

        // Delete old image files
        oldImages.forEach((img) => {
          const oldPath = path.join(__dirname, "..", img.image_url);
          if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
        });

        // Delete database records
        await db.query(`DELETE FROM product_images WHERE product_id = ?`, [
          productId,
        ]);

        // Insert new uploaded file images
        for (let i = 0; i < req.files.length; i++) {
          const imageUrl = `/uploads/products/${req.files[i].filename}`;
          const isPrimary = i === 0 ? true : false;
          await db.query(
            `INSERT INTO product_images (product_id, image_url, is_primary) VALUES (?, ?, ?)`,
            [productId, imageUrl, isPrimary],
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
                  [productId, imageUrl],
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
      if (req.file) fs.unlinkSync(req.file.path);
      console.error(err);
      res.status(500).json({ error: err.message });
    }
  },
);

// 4. Delete Product
router.delete("/products/:id", verifyToken, adminOnly, async (req, res) => {
  try {
    const [product] = await db.query(
      `SELECT image_url FROM products WHERE id = ?`,
      [req.params.id],
    );

    if (product.length === 0) {
      return res.status(404).json({ message: "Product not found" });
    }

    // Delete image file
    if (product[0].image_url) {
      const imagePath = path.join(__dirname, "..", product[0].image_url);
      if (fs.existsSync(imagePath)) fs.unlinkSync(imagePath);
    }

    await db.query(`DELETE FROM products WHERE id = ?`, [req.params.id]);
    res.json({ message: "Product deleted successfully" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============ USER MANAGEMENT ============

// 5. Get All Users
router.get("/users", verifyToken, adminOnly, async (req, res) => {
  try {
    const [users] = await db.query(
      `SELECT id, name, email, role, phone, created_at FROM users ORDER BY created_at DESC`,
    );
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 6. Update User Role
router.put("/users/:id/role", verifyToken, adminOnly, async (req, res) => {
  const { role } = req.body;

  if (!["user", "admin"].includes(role)) {
    return res.status(400).json({ message: "Invalid role" });
  }

  try {
    await db.query(`UPDATE users SET role = ? WHERE id = ?`, [
      role,
      req.params.id,
    ]);
    res.json({ message: "User role updated successfully" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 7. Delete User
router.delete("/users/:id", verifyToken, adminOnly, async (req, res) => {
  try {
    await db.query(`DELETE FROM users WHERE id = ?`, [req.params.id]);
    res.json({ message: "User deleted successfully" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============ ORDER MANAGEMENT ============

// 8. Get All Orders
router.get("/orders", verifyToken, adminOnly, async (req, res) => {
  try {
    const [orders] = await db.query(
      `SELECT o.*, u.name as user_name, u.email, a.city, a.address_line1 
       FROM orders o 
       JOIN users u ON o.user_id = u.id 
       JOIN addresses a ON o.address_id = a.id 
       ORDER BY o.created_at DESC`,
    );
    res.json(orders);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 9. Get Order Details with Items
router.get("/orders/:id", verifyToken, adminOnly, async (req, res) => {
  try {
    const [order] = await db.query(
      `SELECT o.*, u.name, u.email, a.* FROM orders o 
       JOIN users u ON o.user_id = u.id 
       JOIN addresses a ON o.address_id = a.id 
       WHERE o.id = ?`,
      [req.params.id],
    );

    if (order.length === 0) {
      return res.status(404).json({ message: "Order not found" });
    }

    const [items] = await db.query(
      `SELECT oi.*, p.name, p.image_url FROM order_items oi 
       JOIN products p ON oi.product_id = p.id 
       WHERE oi.order_id = ?`,
      [req.params.id],
    );

    res.json({ ...order[0], items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 10. Update Order Status
router.put("/orders/:id/status", verifyToken, adminOnly, async (req, res) => {
  const { status } = req.body;
  const validStatuses = [
    "pending",
    "confirmed",
    "shipped",
    "delivered",
    "cancelled",
  ];

  if (!validStatuses.includes(status)) {
    return res.status(400).json({ message: "Invalid status" });
  }

  try {
    await db.query(`UPDATE orders SET status = ? WHERE id = ?`, [
      status,
      req.params.id,
    ]);
    res.json({ message: "Order status updated successfully" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 11. Get Dashboard Statistics
router.get("/stats/dashboard", verifyToken, adminOnly, async (req, res) => {
  try {
    const [totalUsers] = await db.query(`SELECT COUNT(*) as count FROM users`);
    const [totalProducts] = await db.query(
      `SELECT COUNT(*) as count FROM products`,
    );
    const [totalOrders] = await db.query(
      `SELECT COUNT(*) as count FROM orders`,
    );
    const [totalRevenue] = await db.query(
      `SELECT COALESCE(SUM(total_amount), 0) as total FROM orders WHERE status != 'cancelled'`,
    );

    res.json({
      totalUsers: totalUsers[0].count,
      totalProducts: totalProducts[0].count,
      totalOrders: totalOrders[0].count,
      totalRevenue: totalRevenue[0].total,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
