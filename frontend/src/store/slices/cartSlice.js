import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import api from '../../services/api';

export const getCartLineKey = (item) => {
  if (!item) return '';
  if (item.item_key) return String(item.item_key);
  const id = String(item.id || item.product_id || '');
  return item.variant_id ? `${id}::${item.variant_id}` : id;
};

const getMaxStock = (item) => {
  const s = Number(item?.stock_quantity);
  return Number.isFinite(s) && s > 0 ? s : 500;
};

const loadCartFromStorage = () => {
  try {
    const serializedState = localStorage.getItem('agrivision_cart');
    if (serializedState === null) {
      return { items: [], savedForLater: [], totalAmount: 0, isOpen: false };
    }
    const parsed = JSON.parse(serializedState);
    return {
      items: Array.isArray(parsed.items) ? parsed.items : [],
      savedForLater: Array.isArray(parsed.savedForLater) ? parsed.savedForLater : [],
      totalAmount: Number(parsed.totalAmount || 0),
      isOpen: false,
    };
  } catch (err) {
    console.error('Could not load cart from storage', err);
    return { items: [], savedForLater: [], totalAmount: 0, isOpen: false };
  }
};

const saveCartToStorage = (state) => {
  try {
    const serializedState = JSON.stringify({
      items: state.items,
      savedForLater: state.savedForLater || [],
      totalAmount: state.totalAmount,
    });
    localStorage.setItem('agrivision_cart', serializedState);
  } catch (err) {
    console.error('Could not save cart to storage', err);
  }
};

const calculateTotal = (items) => {
  return Number(
    items.reduce((total, item) => total + Number(item.price || 0) * Number(item.quantity || 1), 0).toFixed(2)
  );
};

export const fetchServerCart = createAsyncThunk('cart/fetchServerCart', async () => {
  const res = await api.get('/marketplace/cart');
  return res.data;
});

export const mergeGuestCartToServer = createAsyncThunk('cart/mergeGuestCart', async (items = []) => {
  const payload = items.map((it) => ({
    product_id: String(it.id || it.product_id),
    variant_id: it.variant_id || undefined,
    quantity: Math.max(1, Number(it.quantity || 1)),
    purchase_mode: it.purchase_mode || 'onetime',
    save_for_later: Boolean(it.save_for_later),
  }));
  const res = await api.post('/marketplace/cart/merge', { items: payload });
  return res.data;
});

const initialState = loadCartFromStorage();

const cartSlice = createSlice({
  name: 'cart',
  initialState,
  reducers: {
    addItem: (state, action) => {
      const { _openDrawer = true, ...product } = action.payload || {};
      const incomingQty = Math.max(1, Number(product.quantity || 1));
      const key = getCartLineKey(product);
      const existingItem = state.items.find((item) => getCartLineKey(item) === key);
      const maxStock = getMaxStock(product);

      if (existingItem) {
        const cap = Math.min(maxStock, getMaxStock(existingItem));
        existingItem.quantity = Math.min(cap, Number(existingItem.quantity || 1) + incomingQty);
        if (Number(product.price) > 0) existingItem.price = Number(product.price);
        if (product.stock_quantity !== undefined) existingItem.stock_quantity = product.stock_quantity;
      } else {
        state.items.push({
          ...product,
          item_key: key,
          quantity: Math.min(maxStock, incomingQty),
        });
      }
      state.totalAmount = calculateTotal(state.items);
      if (_openDrawer) {
        state.isOpen = true;
      }
      saveCartToStorage(state);
    },
    removeItem: (state, action) => {
      const target = String(action.payload);
      state.items = state.items.filter(
        (item) => getCartLineKey(item) !== target && String(item.id) !== target
      );
      state.totalAmount = calculateTotal(state.items);
      saveCartToStorage(state);
    },
    updateQuantity: (state, action) => {
      const { id, variant_id, item_key, quantity } = action.payload || {};
      const targetKey = item_key || getCartLineKey({ id, variant_id });
      const idx = state.items.findIndex(
        (item) =>
          getCartLineKey(item) === targetKey ||
          (!variant_id && !item_key && String(item.id) === String(id))
      );
      if (idx === -1) return;
      const nextQty = Number(quantity);
      if (!Number.isFinite(nextQty) || nextQty <= 0) {
        state.items.splice(idx, 1);
      } else {
        const cap = getMaxStock(state.items[idx]);
        state.items[idx].quantity = Math.max(1, Math.min(cap, Math.floor(nextQty)));
      }
      state.totalAmount = calculateTotal(state.items);
      saveCartToStorage(state);
    },
    saveForLater: (state, action) => {
      const target = String(action.payload);
      const idx = state.items.findIndex(
        (item) => getCartLineKey(item) === target || String(item.id) === target
      );
      if (idx === -1) return;
      const [item] = state.items.splice(idx, 1);
      if (!Array.isArray(state.savedForLater)) state.savedForLater = [];
      const existsSaved = state.savedForLater.some(
        (s) => getCartLineKey(s) === getCartLineKey(item)
      );
      if (!existsSaved) {
        state.savedForLater.unshift({ ...item, save_for_later: true });
      }
      state.totalAmount = calculateTotal(state.items);
      saveCartToStorage(state);
    },
    moveToCart: (state, action) => {
      const target = String(action.payload);
      if (!Array.isArray(state.savedForLater)) state.savedForLater = [];
      const idx = state.savedForLater.findIndex(
        (item) => getCartLineKey(item) === target || String(item.id) === target
      );
      if (idx === -1) return;
      const [item] = state.savedForLater.splice(idx, 1);
      const clean = { ...item, save_for_later: false, quantity: Math.max(1, Number(item.quantity || 1)) };
      const existing = state.items.find((i) => getCartLineKey(i) === getCartLineKey(clean));
      if (existing) {
        existing.quantity = Math.min(getMaxStock(existing), existing.quantity + clean.quantity);
      } else {
        state.items.push(clean);
      }
      state.totalAmount = calculateTotal(state.items);
      saveCartToStorage(state);
    },
    removeSavedItem: (state, action) => {
      const target = String(action.payload);
      if (!Array.isArray(state.savedForLater)) state.savedForLater = [];
      state.savedForLater = state.savedForLater.filter(
        (item) => getCartLineKey(item) !== target && String(item.id) !== target
      );
      saveCartToStorage(state);
    },
    setCartState: (state, action) => {
      const payload = action.payload || {};
      if (Array.isArray(payload.items)) {
        state.items = payload.items;
      }
      if (Array.isArray(payload.saved_for_later)) {
        state.savedForLater = payload.saved_for_later;
      }
      state.totalAmount = calculateTotal(state.items);
      saveCartToStorage(state);
    },
    clearCart: (state) => {
      state.items = [];
      state.totalAmount = 0;
      saveCartToStorage(state);
    },
    toggleCart: (state) => {
      state.isOpen = !state.isOpen;
    },
    openCart: (state) => {
      state.isOpen = true;
    },
    closeCart: (state) => {
      state.isOpen = false;
    },
  },
  extraReducers: (builder) => {
    const clearOnLogout = (state) => {
      state.items = [];
      state.savedForLater = [];
      state.totalAmount = 0;
      state.isOpen = false;
      try {
        localStorage.removeItem('agrivision_cart');
      } catch {}
    };
    const applyServerPayload = (state, action) => {
      if (action.payload && Array.isArray(action.payload.items)) {
        state.items = action.payload.items;
        state.savedForLater = Array.isArray(action.payload.saved_for_later)
          ? action.payload.saved_for_later
          : [];
        state.totalAmount = calculateTotal(state.items);
        saveCartToStorage(state);
      }
    };
    builder
      .addCase('auth/logout', clearOnLogout)
      .addCase('auth/logoutUser/fulfilled', clearOnLogout)
      .addCase(fetchServerCart.fulfilled, applyServerPayload)
      .addCase(mergeGuestCartToServer.fulfilled, applyServerPayload);
  },
});

export const {
  addItem,
  removeItem,
  updateQuantity,
  saveForLater,
  moveToCart,
  removeSavedItem,
  setCartState,
  clearCart,
  toggleCart,
  openCart,
  closeCart,
} = cartSlice.actions;

export default cartSlice.reducer;
