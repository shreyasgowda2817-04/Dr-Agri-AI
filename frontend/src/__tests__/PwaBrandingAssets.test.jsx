import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import authReducer from '../store/slices/authSlice';
import cartReducer from '../store/slices/cartSlice';
import ProtectedRoute from '../components/layout/ProtectedRoute';

const PUBLIC_DIR = path.resolve(process.cwd(), 'public');
const ICONS_DIR = path.join(PUBLIC_DIR, 'icons');

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  expect(buf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height };
}

describe('PWA Manifest, Icons & Branding Integrity', () => {
  it('verifies all required icons exist in public/icons with exact pixel dimensions and manifest references', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'manifest.json'), 'utf8'));
    expect(manifest.name).toBe('Dr Agri AI');
    expect(manifest.short_name).toBe('Dr Agri AI');
    expect(manifest.display).toBe('standalone');
    expect(manifest.background_color).toBe('#FFFFFF');
    expect(manifest.theme_color).toBe('#00875A');
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');

    const expectedSizes = new Set();
    manifest.icons.forEach((icon) => {
      const cleanRel = icon.src.split('?')[0].replace(/^\//, '');
      const absPath = path.join(PUBLIC_DIR, cleanRel);
      expect(fs.existsSync(absPath)).toBe(true);
      const [w, h] = icon.sizes.split('x').map(Number);
      const actual = readPngDimensions(absPath);
      expect(actual.width).toBe(w);
      expect(actual.height).toBe(h);
      expectedSizes.add(`${icon.sizes}:${icon.purpose}`);
    });

    expect(expectedSizes.has('192x192:any')).toBe(true);
    expect(expectedSizes.has('512x512:any')).toBe(true);
    expect(expectedSizes.has('192x192:maskable')).toBe(true);
    expect(expectedSizes.has('512x512:maskable')).toBe(true);

    const requiredFiles = [
      'favicon.ico',
      'favicon-16x16.png',
      'favicon-32x32.png',
      'favicon-48x48.png',
      'apple-touch-icon.png',
      'icon-72x72.png',
      'icon-96x96.png',
      'icon-128x128.png',
      'icon-144x144.png',
      'icon-152x152.png',
      'icon-192x192.png',
      'icon-384x384.png',
      'icon-512x512.png',
      'icon-1024x1024.png',
      'maskable-icon-192x192.png',
      'maskable-icon-512x512.png',
    ];
    for (const file of requiredFiles) {
      expect(fs.existsSync(path.join(ICONS_DIR, file))).toBe(true);
    }

    // Legacy obsolete icons must be removed
    for (const legacy of ['logo.png', 'logo-192.png', 'logo-192.webp', 'logo-512.png', 'logo-maskable-512.png', 'favicon.png', 'favicon.svg']) {
      expect(fs.existsSync(path.join(PUBLIC_DIR, legacy))).toBe(false);
    }
  });

  it('verifies index.html and sw.js reference only updated icons without legacy favicon/logo links', () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    expect(html).toContain('/icons/favicon.ico?v=2');
    expect(html).toContain('/icons/apple-touch-icon.png?v=2');
    expect(html).not.toContain('/logo-192.png');
    expect(html).not.toContain('/favicon.png');
    expect(html).not.toContain('/favicon.svg');

    const sw = fs.readFileSync(path.join(PUBLIC_DIR, 'sw.js'), 'utf8');
    expect(sw).toContain('dr-agri-v7');
    expect(sw).toContain('/icons/icon-192x192.png?v=2');
    expect(sw).not.toContain('/logo-192.png');
  });

  it('renders crisp white splash screen with D-shaped logo and Dr Agri AI title during initial auth resolution', () => {
    const store = configureStore({
      reducer: { auth: authReducer, cart: cartReducer },
      preloadedState: {
        auth: {
          user: null,
          token: null,
          isAuthenticated: false,
          isInitializing: true,
          authLoading: true,
          hasResolvedInitialAuth: false,
        },
        cart: { items: [], savedForLater: [], totalAmount: 0, isOpen: false },
      },
    });

    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/dashboard']}>
          <ProtectedRoute />
        </MemoryRouter>
      </Provider>
    );

    const splash = screen.getByTestId('pwa-splash-screen');
    expect(splash.className).toContain('bg-white');
    expect(screen.getByText('Dr Agri AI')).toBeTruthy();
    expect(screen.getByTestId('app-logo-image').getAttribute('src')).toContain('/icons/icon-192x192.png');
  });
});
