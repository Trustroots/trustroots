const { readFileSync } = require('node:fs') as typeof import('node:fs');
const { htmlToText } = require('html-to-text') as typeof import('html-to-text');

const html = readFileSync('./mass-email-content.html', 'utf8');
console.log(htmlToText(html, { wordwrap: 70 }));
