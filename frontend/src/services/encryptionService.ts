/**
 * Client-Side End-to-End Encryption Service
 * Implements AES-256-GCM encryption with secure key management
 */

import CryptoJS from 'crypto-js';
import { nacl, util } from 'tweetnacl-ts';

export interface EncryptionResult {
  encryptedData: string;
  key: string;
  iv: string;
  authTag?: string;
  algorithm: string;
}

export interface DecryptionParams {
  encryptedData: string;
  key: string;
  iv: string;
  authTag?: string;
  algorithm: string;
}

export interface KeyPair {
  publicKey: string;
  privateKey: string;
}

export interface FileEncryptionResult {
  encryptedFile: Blob;
  encryptedKey: string;
  iv: string;
  authTag: string;
  checksum: string;
}

class EncryptionService {
  private isInitialized = false;
  private userKeyPair: KeyPair | null = null;
  private masterKey: string | null = null;

  /**
   * Initialize the encryption service
   */
  async initialize(): Promise<void> {
    try {
      // Check if Web Crypto API is available
      if (!window.crypto || !window.crypto.subtle) {
        throw new Error('Web Crypto API not supported');
      }

      // Check if we have stored keys
      await this.loadStoredKeys();
      
      this.isInitialized = true;
      console.log('Encryption service initialized successfully');
    } catch (error) {
      console.error('Failed to initialize encryption service:', error);
      throw error;
    }
  }

  /**
   * Generate a new key pair for the user
   */
  async generateKeyPair(): Promise<KeyPair> {
    try {
      const keyPair = nacl.box.keyPair();
      
      const publicKey = util.encodeBase64(keyPair.publicKey);
      const privateKey = util.encodeBase64(keyPair.secretKey);
      
      this.userKeyPair = { publicKey, privateKey };
      
      return this.userKeyPair;
    } catch (error) {
      console.error('Failed to generate key pair:', error);
      throw new Error('Key pair generation failed');
    }
  }

  /**
   * Generate a secure random key for file encryption
   */
  generateFileKey(): string {
    const key = window.crypto.getRandomValues(new Uint8Array(32));
    return util.encodeBase64(key);
  }

  /**
   * Generate a secure random IV
   */
  generateIV(): string {
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    return util.encodeBase64(iv);
  }

  /**
   * Encrypt a file using AES-256-GCM
   */
  async encryptFile(file: File, password?: string): Promise<FileEncryptionResult> {
    try {
      if (!this.isInitialized) {
        throw new Error('Encryption service not initialized');
      }

      // Generate file encryption key
      const fileKey = this.generateFileKey();
      const iv = this.generateIV();

      // Read file as array buffer
      const fileBuffer = await file.arrayBuffer();
      
      // Import key for Web Crypto API
      const cryptoKey = await window.crypto.subtle.importKey(
        'raw',
        util.decodeBase64(fileKey),
        { name: 'AES-GCM' },
        false,
        ['encrypt']
      );

      // Encrypt file
      const encryptedBuffer = await window.crypto.subtle.encrypt(
        {
          name: 'AES-GCM',
          iv: util.decodeBase64(iv),
          tagLength: 128
        },
        cryptoKey,
        fileBuffer
      );

      // Extract auth tag (last 16 bytes)
      const encryptedData = new Uint8Array(encryptedBuffer);
      const authTag = encryptedData.slice(-16);
      const ciphertext = encryptedData.slice(0, -16);

      // Create encrypted blob
      const encryptedFile = new Blob([ciphertext], { type: 'application/octet-stream' });

      // Encrypt the file key with user's public key or password
      let encryptedKey: string;
      if (password) {
        encryptedKey = this.encryptWithPassword(fileKey, password);
      } else if (this.userKeyPair) {
        encryptedKey = this.encryptWithPublicKey(fileKey, this.userKeyPair.publicKey);
      } else {
        throw new Error('No encryption method available');
      }

      // Generate checksum
      const checksum = await this.generateChecksum(new Uint8Array(encryptedBuffer));

      return {
        encryptedFile,
        encryptedKey,
        iv,
        authTag: util.encodeBase64(authTag),
        checksum
      };
    } catch (error) {
      console.error('File encryption failed:', error);
      throw new Error('File encryption failed');
    }
  }

  /**
   * Decrypt a file using AES-256-GCM
   */
  async decryptFile(
    encryptedFile: Blob,
    encryptedKey: string,
    iv: string,
    authTag: string,
    password?: string
  ): Promise<Blob> {
    try {
      if (!this.isInitialized) {
        throw new Error('Encryption service not initialized');
      }

      // Decrypt the file key
      let fileKey: string;
      if (password) {
        fileKey = this.decryptWithPassword(encryptedKey, password);
      } else if (this.userKeyPair) {
        fileKey = this.decryptWithPrivateKey(encryptedKey, this.userKeyPair.privateKey);
      } else {
        throw new Error('No decryption method available');
      }

      // Read encrypted file
      const encryptedBuffer = await encryptedFile.arrayBuffer();
      const ciphertext = new Uint8Array(encryptedBuffer);
      const authTagBytes = util.decodeBase64(authTag);

      // Combine ciphertext and auth tag
      const combined = new Uint8Array(ciphertext.length + authTagBytes.length);
      combined.set(ciphertext);
      combined.set(authTagBytes, ciphertext.length);

      // Import key for Web Crypto API
      const cryptoKey = await window.crypto.subtle.importKey(
        'raw',
        util.decodeBase64(fileKey),
        { name: 'AES-GCM' },
        false,
        ['decrypt']
      );

      // Decrypt file
      const decryptedBuffer = await window.crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: util.decodeBase64(iv),
          tagLength: 128
        },
        cryptoKey,
        combined
      );

      return new Blob([decryptedBuffer]);
    } catch (error) {
      console.error('File decryption failed:', error);
      throw new Error('File decryption failed');
    }
  }

  /**
   * Encrypt data with password using PBKDF2 + AES-256-GCM
   */
  encryptWithPassword(data: string, password: string): string {
    try {
      const salt = CryptoJS.lib.WordArray.random(16);
      const key = CryptoJS.PBKDF2(password, salt, {
        keySize: 8, // 256 bits
        iterations: 100000,
        hasher: CryptoJS.algo.SHA256
      });

      const iv = CryptoJS.lib.WordArray.random(12);
      const encrypted = CryptoJS.AES.encrypt(data, key, {
        iv: iv,
        mode: CryptoJS.mode.GCM,
        padding: CryptoJS.pad.NoPadding
      });

      const result = {
        salt: salt.toString(CryptoJS.enc.Base64),
        iv: iv.toString(CryptoJS.enc.Base64),
        data: encrypted.toString(),
        authTag: encrypted.tag?.toString(CryptoJS.enc.Base64) || ''
      };

      return btoa(JSON.stringify(result));
    } catch (error) {
      console.error('Password encryption failed:', error);
      throw new Error('Password encryption failed');
    }
  }

  /**
   * Decrypt data with password
   */
  decryptWithPassword(encryptedData: string, password: string): string {
    try {
      const parsed = JSON.parse(atob(encryptedData));
      const salt = CryptoJS.enc.Base64.parse(parsed.salt);
      const iv = CryptoJS.enc.Base64.parse(parsed.iv);

      const key = CryptoJS.PBKDF2(password, salt, {
        keySize: 8,
        iterations: 100000,
        hasher: CryptoJS.algo.SHA256
      });

      const decrypted = CryptoJS.AES.decrypt(parsed.data, key, {
        iv: iv,
        mode: CryptoJS.mode.GCM,
        padding: CryptoJS.pad.NoPadding
      });

      return decrypted.toString(CryptoJS.enc.Utf8);
    } catch (error) {
      console.error('Password decryption failed:', error);
      throw new Error('Password decryption failed');
    }
  }

  /**
   * Encrypt data with public key using NaCl Box
   */
  encryptWithPublicKey(data: string, publicKey: string): string {
    try {
      const message = util.decodeUTF8(data);
      const publicKeyBytes = util.decodeBase64(publicKey);
      const nonce = nacl.randomBytes(24);

      if (!this.userKeyPair) {
        throw new Error('User key pair not available');
      }

      const privateKeyBytes = util.decodeBase64(this.userKeyPair.privateKey);
      const encrypted = nacl.box(message, nonce, publicKeyBytes, privateKeyBytes);

      const result = {
        nonce: util.encodeBase64(nonce),
        data: util.encodeBase64(encrypted)
      };

      return btoa(JSON.stringify(result));
    } catch (error) {
      console.error('Public key encryption failed:', error);
      throw new Error('Public key encryption failed');
    }
  }

  /**
   * Decrypt data with private key
   */
  decryptWithPrivateKey(encryptedData: string, privateKey: string): string {
    try {
      const parsed = JSON.parse(atob(encryptedData));
      const nonce = util.decodeBase64(parsed.nonce);
      const data = util.decodeBase64(parsed.data);
      const privateKeyBytes = util.decodeBase64(privateKey);

      if (!this.userKeyPair) {
        throw new Error('User key pair not available');
      }

      const publicKeyBytes = util.decodeBase64(this.userKeyPair.publicKey);
      const decrypted = nacl.box.open(data, nonce, publicKeyBytes, privateKeyBytes);

      if (!decrypted) {
        throw new Error('Decryption failed');
      }

      return util.encodeUTF8(decrypted);
    } catch (error) {
      console.error('Private key decryption failed:', error);
      throw new Error('Private key decryption failed');
    }
  }

  /**
   * Generate SHA-256 checksum
   */
  async generateChecksum(data: Uint8Array): Promise<string> {
    const hashBuffer = await window.crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  }

  /**
   * Verify file integrity
   */
  async verifyChecksum(data: Uint8Array, expectedChecksum: string): Promise<boolean> {
    const actualChecksum = await this.generateChecksum(data);
    return actualChecksum === expectedChecksum;
  }

  /**
   * Store keys securely in browser
   */
  async storeKeys(keyPair: KeyPair, masterKey: string): Promise<void> {
    try {
      // Encrypt private key with master key
      const encryptedPrivateKey = this.encryptWithPassword(keyPair.privateKey, masterKey);
      
      // Store in secure storage
      localStorage.setItem('publicKey', keyPair.publicKey);
      localStorage.setItem('encryptedPrivateKey', encryptedPrivateKey);
      
      // Store master key hash for verification
      const masterKeyHash = await this.generateChecksum(util.decodeUTF8(masterKey));
      localStorage.setItem('masterKeyHash', masterKeyHash);
      
      this.userKeyPair = keyPair;
      this.masterKey = masterKey;
    } catch (error) {
      console.error('Failed to store keys:', error);
      throw new Error('Key storage failed');
    }
  }

  /**
   * Load stored keys
   */
  async loadStoredKeys(): Promise<void> {
    try {
      const publicKey = localStorage.getItem('publicKey');
      const encryptedPrivateKey = localStorage.getItem('encryptedPrivateKey');
      
      if (publicKey && encryptedPrivateKey) {
        // Keys are stored but we need master key to decrypt private key
        // This will be provided during login
        this.userKeyPair = { publicKey, privateKey: '' };
      }
    } catch (error) {
      console.error('Failed to load stored keys:', error);
    }
  }

  /**
   * Unlock stored keys with master key
   */
  async unlockKeys(masterKey: string): Promise<boolean> {
    try {
      const publicKey = localStorage.getItem('publicKey');
      const encryptedPrivateKey = localStorage.getItem('encryptedPrivateKey');
      const storedMasterKeyHash = localStorage.getItem('masterKeyHash');
      
      if (!publicKey || !encryptedPrivateKey || !storedMasterKeyHash) {
        return false;
      }
      
      // Verify master key
      const masterKeyHash = await this.generateChecksum(util.decodeUTF8(masterKey));
      if (masterKeyHash !== storedMasterKeyHash) {
        throw new Error('Invalid master key');
      }
      
      // Decrypt private key
      const privateKey = this.decryptWithPassword(encryptedPrivateKey, masterKey);
      
      this.userKeyPair = { publicKey, privateKey };
      this.masterKey = masterKey;
      
      return true;
    } catch (error) {
      console.error('Failed to unlock keys:', error);
      return false;
    }
  }

  /**
   * Clear all stored keys
   */
  clearKeys(): void {
    localStorage.removeItem('publicKey');
    localStorage.removeItem('encryptedPrivateKey');
    localStorage.removeItem('masterKeyHash');
    
    this.userKeyPair = null;
    this.masterKey = null;
  }

  /**
   * Get current user's public key
   */
  getPublicKey(): string | null {
    return this.userKeyPair?.publicKey || null;
  }

  /**
   * Check if encryption service is ready
   */
  isReady(): boolean {
    return this.isInitialized && this.userKeyPair !== null;
  }

  /**
   * Generate secure random password
   */
  generateSecurePassword(length: number = 32): string {
    const charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*';
    const array = new Uint8Array(length);
    window.crypto.getRandomValues(array);
    
    return Array.from(array, byte => charset[byte % charset.length]).join('');
  }

  /**
   * Derive key from password using PBKDF2
   */
  async deriveKeyFromPassword(password: string, salt: string, iterations: number = 100000): Promise<string> {
    const encoder = new TextEncoder();
    const passwordBuffer = encoder.encode(password);
    const saltBuffer = encoder.encode(salt);

    const keyMaterial = await window.crypto.subtle.importKey(
      'raw',
      passwordBuffer,
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );

    const derivedKey = await window.crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: saltBuffer,
        iterations,
        hash: 'SHA-256'
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      true,
      ['encrypt', 'decrypt']
    );

    const exportedKey = await window.crypto.subtle.exportKey('raw', derivedKey);
    return util.encodeBase64(new Uint8Array(exportedKey));
  }
}

// Export singleton instance
export const encryptionService = new EncryptionService();
