const express = require('express');
const path = require('path');
const nodemailer = require('nodemailer');
const multer = require('multer');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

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

// Email transporter
const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS
  }
});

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

  const mailOptions = {
    from: process.env.EMAIL_USER,
    to: process.env.EMAIL_USER,
    replyTo: email,
    subject: `Portfolio Contact: ${subject || 'No Subject'}`,
    html: `
      <h3>New message from your portfolio site</h3>
      <p><strong>Name:</strong> ${name}</p>
      <p><strong>Email:</strong> ${email}</p>
      <p><strong>Subject:</strong> ${subject || 'N/A'}</p>
      <p><strong>Message:</strong></p>
      <p>${message}</p>
      ${req.file ? `<p><strong>Attachment:</strong> ${req.file.originalname}</p>` : ''}
    `,
    attachments: req.file
      ? [{ filename: req.file.originalname, content: req.file.buffer }]
      : []
  };

  try {
    await transporter.sendMail(mailOptions);
    res.render('contact', { title: 'Contact', currentPage: 'contact', message: 'success' });
  } catch (err) {
    console.error('Email send failed:', err.message);
    res.render('contact', { title: 'Contact', currentPage: 'contact', message: 'error' });
  }
});

// 404 handler
app.use((req, res) => {
  res.status(404).render('home', { title: 'Page Not Found', currentPage: '' });
});

app.listen(PORT, () => {
  console.log(`Portfolio site running at http://localhost:${PORT}`);
});
