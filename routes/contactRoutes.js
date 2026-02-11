const express = require('express');
const router = express.Router();
const db = require('../config/db');
const verifyToken = require('../middleware/authMiddleware');

const isAdmin = (req, res, next) => {
    if (req.user && req.user.role === 'admin') {
        next();
    } else {
        res.status(403).json({ error: 'Admin access required' });
    }
};

// Submit a new contact message
router.post('/', verifyToken, async (req, res) => {
    const { name, email, message } = req.body;
    // user_id is optional (null for guests)
    const userId = req.user ? req.user.id : null;

    if (!name || !email || !message) {
        return res.status(400).json({ error: 'Please provide name, email, and message' });
    }

    try {
        const query = 'INSERT INTO contact_messages (user_id, name, email, message) VALUES (?, ?, ?, ?)';
        await db.query(query, [userId, name, email, message]);
        res.status(201).json({ message: 'Message sent successfully' });
    } catch (err) {
        console.error('Error saving contact message:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// Get all messages (Admin only)
router.get('/', verifyToken, isAdmin, async (req, res) => {
    try {
        const query = 'SELECT * FROM contact_messages ORDER BY created_at DESC';
        const [messages] = await db.query(query);
        res.json(messages);
    } catch (err) {
        console.error('Error fetching messages:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// Get user's messages
router.get('/user', verifyToken, async (req, res) => {
    // If not logged in, verifyToken might have already handled it or req.user is undefined depending on middleware implementation.
    // Assuming verifyToken ensures req.user exists if token is present, otherwise 401.
    // But for contact form, we might want to allow guests? 
    // The requirement says "tab in userdashboard to see ther contactus us message", which implies logged in users.

    try {
        const query = 'SELECT * FROM contact_messages WHERE user_id = ? ORDER BY created_at DESC';
        const [messages] = await db.query(query, [req.user.id]);
        res.json(messages);
    } catch (err) {
        console.error('Error fetching user messages:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// Update message status (Admin only)
router.put('/:id/status', verifyToken, isAdmin, async (req, res) => {
    const { status } = req.body;
    const { id } = req.params;

    if (!['new', 'read', 'replied'].includes(status)) {
        return res.status(400).json({ error: 'Invalid status' });
    }

    try {
        const query = 'UPDATE contact_messages SET status = ? WHERE id = ?';
        await db.query(query, [status, id]);
        res.json({ message: 'Message status updated successfully' });
    } catch (err) {
        console.error('Error updating message status:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
