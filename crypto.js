// crypto.js — Chiffrement de bout en bout (E2EE)
// Utilise Web Crypto API native du navigateur
// Aucune bibliothèque externe nécessaire

const Crypto = {
    
    // --- 1. Générer une paire de clés ECDH (asymétrique) ---
    // Cette paire sert à échanger une clé de session secrète
    async generateKeyPair() {
        const keyPair = await crypto.subtle.generateKey(
            {
                name: 'ECDH',
                namedCurve: 'P-256'
            },
            true,
            ['deriveBits', 'deriveKey']
        );
        return keyPair;
    },

    // --- 2. Exporter une clé publique au format JWK (JSON) ---
    async exportPublicKey(publicKey) {
        const jwk = await crypto.subtle.exportKey('jwk', publicKey);
        return JSON.stringify(jwk);
    },

    // --- 3. Importer une clé publique reçue (format JWK string → CryptoKey) ---
    async importPublicKey(jwkString) {
        const jwk = JSON.parse(jwkString);
        return await crypto.subtle.importKey(
            'jwk',
            jwk,
            { name: 'ECDH', namedCurve: 'P-256' },
            false,
            []
        );
    },

    // --- 4. Échange de clés Diffie-Hellman (ECDH) ---
    async deriveSharedSecret(myPrivateKey, theirPublicKey) {
        const sharedSecret = await crypto.subtle.deriveBits(
            {
                name: 'ECDH',
                public: theirPublicKey
            },
            myPrivateKey,
            256
        );
        return sharedSecret;
    },

    // --- 5. Dériver une clé AES-256-GCM à partir du secret partagé ---
    async deriveAesKey(sharedSecret) {
        const hkdfKey = await crypto.subtle.importKey(
            'raw',
            sharedSecret,
            { name: 'HKDF' },
            false,
            ['deriveKey']
        );

        const aesKey = await crypto.subtle.deriveKey(
            {
                name: 'HKDF',
                hash: 'SHA-256',
                salt: new Uint8Array(32),
                info: new TextEncoder().encode('neka-chat-v1')
            },
            hkdfKey,
            { name: 'AES-GCM', length: 256 },
            false,
            ['encrypt', 'decrypt']
        );

        return aesKey;
    },

    // --- 6. CHIFFRER un message ---
    async encryptMessage(aesKey, plaintext) {
        const encoder = new TextEncoder();
        const data = encoder.encode(plaintext);
        
        const iv = crypto.getRandomValues(new Uint8Array(12));
        
        const encrypted = await crypto.subtle.encrypt(
            { name: 'AES-GCM', iv: iv },
            aesKey,
            data
        );

        const result = new Uint8Array(iv.length + encrypted.byteLength);
        result.set(iv, 0);
        result.set(new Uint8Array(encrypted), iv.length);

        return this.uint8ArrayToBase64(result);
    },

    // --- 7. DÉCHIFFRER un message ---
    async decryptMessage(aesKey, encryptedBase64) {
        const data = this.base64ToUint8Array(encryptedBase64);
        
        const iv = data.slice(0, 12);
        const ciphertext = data.slice(12);

        const decrypted = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: iv },
            aesKey,
            ciphertext
        );

        const decoder = new TextDecoder();
        return decoder.decode(decrypted);
    },

    // --- Utilitaires de conversion ---
    uint8ArrayToBase64(uint8Array) {
        let binary = '';
        for (let i = 0; i < uint8Array.byteLength; i++) {
            binary += String.fromCharCode(uint8Array[i]);
        }
        return btoa(binary);
    },

    base64ToUint8Array(base64) {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes;
    }
};
