import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('Modal UI & UX Integrity', () => {
  const uiDir = path.resolve(__dirname, '..');
  const grnsComponentsDir = path.resolve(__dirname, '../../../app/grns/components');

  it('GrnDetailModal uses size="xl" to ensure merged history and outward tables fit comfortably', () => {
    const grnDetailModalPath = path.join(grnsComponentsDir, 'GrnDetailModal.tsx');
    const content = fs.readFileSync(grnDetailModalPath, 'utf-8');

    expect(content).toContain('size="xl"');
    expect(content).not.toContain('size="lg"');
  });

  it('Modal.module.css defines .xl max-width of at least 1080px and contains overscroll-behavior', () => {
    const cssPath = path.join(uiDir, 'Modal.module.css');
    const content = fs.readFileSync(cssPath, 'utf-8');

    expect(content).toContain('.xl {');
    expect(content).toMatch(/\.xl\s*\{[^}]*max-width:\s*1080px;/);
    expect(content).toContain('overscroll-behavior: contain;');
  });

  it('Modal.tsx locks document.body scroll when open and restores it upon closing', () => {
    const modalPath = path.join(uiDir, 'Modal.tsx');
    const content = fs.readFileSync(modalPath, 'utf-8');

    expect(content).toContain("document.body.style.overflow = 'hidden'");
    expect(content).toContain('document.body.style.overflow = originalBodyOverflow');
    expect(content).toContain('activeModalStack');
  });

  it('GrnStockMovementModal uses ledgerModal with expanded width for multi-column movement table', () => {
    const cssPath = path.resolve(__dirname, '../../../app/grn-stock/page.module.css');
    const content = fs.readFileSync(cssPath, 'utf-8');

    expect(content).toMatch(/\.ledgerModal\s*\{[^}]*max-width:\s*1080px;/);
  });
});
