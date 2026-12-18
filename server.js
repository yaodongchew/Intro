const express = require('express');
const path = require('path');
const multer = require('multer');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// Behind Render's reverse proxy, trust the first hop so req.ip is the real client
app.set('trust proxy', 1);

// Simple in-memory per-IP rate limit: max 5 contact submissions per hour.
// NOTE: resets on restart/sleep (Render free tier), which is fine as best-effort abuse control.
const rateBuckets = new Map();
const RATE_WINDOW_MS = 60 * 60 * 1000;
const RATE_MAX_PER_HOUR = 5;

// Escape untrusted form values before interpolating them into the email HTML body,
// so a visitor cannot inject markup/scripts into the message you receive.
function escapeHtml(value) {
  if (value === undefined || value === null) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// File upload config: accept PDF only, max 5MB, stored in memory
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'application/pdf') {
      cb(null, true);
    } else {
      cb(new Error('Only PDF files are allowed'));
    }
  }
});

// View engine setup
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Body parser for form submissions
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Static files
app.use(express.static(path.join(__dirname, 'public')));

// Dynamic experience calculation (first role: Feb 2024)
function getExperience() {
  const startDate = new Date(2024, 1); // Feb 2024
  const now = new Date();
  let years = now.getFullYear() - startDate.getFullYear();
  let months = now.getMonth() - startDate.getMonth();
  if (months < 0) {
    years--;
    months += 12;
  }
  if (years > 0 && months > 0) return `${years}+ years`;
  if (years > 0) return `${years}+ year${years > 1 ? 's' : ''}`;
  return `${months} months`;
}

app.locals.experience = getExperience();

// Routes
app.get('/', (req, res) => {
  res.render('home', { title: 'Home', currentPage: 'home' });
});

app.get('/about', (req, res) => {
  res.render('about', { title: 'About Me', currentPage: 'about' });
});

app.get('/experience', (req, res) => {
  res.render('experience', { title: 'Experience', currentPage: 'experience' });
});

app.get('/projects', (req, res) => {
  res.render('projects', { title: 'Projects', currentPage: 'projects' });
});

app.get('/contact', (req, res) => {
  res.render('contact', { title: 'Contact', currentPage: 'contact', message: null });
});

app.post('/contact', upload.single('attachment'), async (req, res) => {
  const { name, email, subject, message } = req.body;
  const render = (message_state) =>
    res.render('contact', { title: 'Contact', currentPage: 'contact', message: message_state });

  // 1) Honeypot: the hidden 'company' field is invisible to humans but auto-filled
  //    by naive bots. If it has any value, silently fake success and never send email,
  //    so the bot gets no signal that it was caught.
  const honeypot = req.body.company;
  if (honeypot && String(honeypot).trim() !== '') {
    return render('success');
  }

  // 2) Per-IP rate limit: max RATE_MAX_PER_HOUR submissions per rolling hour.
  const ip = req.ip || 'unknown';
  const now = Date.now();
  const hits = (rateBuckets.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (hits.length >= RATE_MAX_PER_HOUR) {
    console.warn(`Contact rate limit exceeded for ${ip}`);
    return render('error');
  }
  hits.push(now);
  rateBuckets.set(ip, hits);

  // 3) PDF magic-bytes check: don't trust the browser-supplied MIME type alone.
  //    A real PDF starts with the ASCII signature "%PDF-".
  if (req.file) {
    const head = req.file.buffer.slice(0, 5).toString('latin1');
    if (head !== '%PDF-') {
      console.warn(`Rejected non-PDF upload: ${req.file.originalname}`);
      return render('error');
    }
  }

  const payload = {
    from: 'Portfolio Contact <onboarding@resend.dev>',
    to: [process.env.EMAIL_USER],
    reply_to: email,
    subject: `Portfolio Contact: ${subject || 'No Subject'}`,
    html: `
      <h3>New message from your portfolio site</h3>
      <p><strong>Name:</strong> ${escapeHtml(name)}</p>
      <p><strong>Email:</strong> ${escapeHtml(email)}</p>
      <p><strong>Subject:</strong> ${escapeHtml(subject || 'N/A')}</p>
      <p><strong>Message:</strong></p>
      <p>${escapeHtml(message)}</p>
      ${req.file ? `<p><strong>Attachment:</strong> ${escapeHtml(req.file.originalname)}</p>` : ''}
    `,
    attachments: req.file
      ? [{ filename: req.file.originalname, content: req.file.buffer.toString('base64') }]
      : []
  };

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.message || `Resend API error ${response.status}`);
    }

    render('success');
  } catch (err) {
    console.error('Email send failed:', err.message);
    render('error');
  }
});

// 404 handler
app.use((req, res) => {
  res.status(404).render('home', { title: 'Page Not Found', currentPage: '' });
});

app.listen(PORT, () => {
  console.log(`Portfolio site running at http://localhost:${PORT}`);
});
