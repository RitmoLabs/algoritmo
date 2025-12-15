// server.js
const express = require('express');
const path = require('path');

const app = express();
const PORT = 3000;
const root = __dirname; // Serve files from this directory

// Serve static files (index.html, assets, etc.)
app.use(express.static(root));

// Fallback: send index.html for any route
app.use((req, res) => {
  res.sendFile(path.join(root, 'index.html'));
});

app.listen(PORT, () => {
  console.log(`🚀 OAuth-test server listening on http://localhost:${PORT}`);
});(PORT, () => {
  console.log(`🚀 OAuth-test server listening on http://localhost:${PORT}`);
});
