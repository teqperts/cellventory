const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function collectJsFiles(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectJsFiles(fullPath));
    } else if (entry.isFile() && (entry.name.endsWith('.js') || entry.name.endsWith('.jsx'))) {
      files.push(fullPath);
    }
  }
  return files;
}

describe('Dark-mode theme contrast guards', () => {
  test('theme defines a translucent primaryTint token for dark-mode highlights', () => {
    const themePath = path.join(ROOT, 'constants', 'theme.js');
    const source = fs.readFileSync(themePath, 'utf8');
    expect(source).toMatch(/primaryTint:\s*['"]rgba\(/);
  });

  test('no screen or component uses colors.primaryLight as a backgroundColor', () => {
    const targetDirs = ['screens', 'components'].map((d) => path.join(ROOT, d));
    const violations = [];

    for (const dir of targetDirs) {
      for (const file of collectJsFiles(dir)) {
        const content = fs.readFileSync(file, 'utf8');
        if (/backgroundColor\s*:\s*colors\.primaryLight\b/.test(content)) {
          violations.push(path.relative(ROOT, file));
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
