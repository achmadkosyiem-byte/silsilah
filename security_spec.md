# Security Specification — Sanak (Silsilah Keluarga Interaktif)

## 1. Data Invariants
1. Hanya pengguna dengan akun terverifikasi (`request.auth.token.email_verified == true`) yang dapat membaca atau menulis data keluarga.
2. Hak Pengurus/Admin ditentukan melalui email terverifikasi (`achmadkosyiem@gmail.com`) atau keberadaan dokumen di `/admins/{uid}`. Pengguna biasa tidak pernah bisa mengangkat dirinya sendiri menjadi admin.
3. Penambahan simpul `/familyMembers/{memberId}` resmi hanya boleh dilakukan oleh Pengurus (`isAdmin()`). Anggota biasa hanya dapat mengajukan melalui `/memberRequests/{requestId}` dengan `status == 'pending'`, `verificationCodeHash`, dan `securityAnswer`.
4. Status `/memberRequests/{requestId}` bersifat terminal: setelah `approved` atau `rejected`, non-admin tidak dapat mengubahnya.
5. Data pribadi sensitif (email, nomor telepon, alamat rumah, kontak darurat) diisolasi di `/users/{uid}/private/contact` dan hanya dapat dibaca/ditulis oleh pemilik akun (`isOwner(uid)`) atau Pengurus (`isAdmin()`).
6. Foto di `/photos/{photoId}` wajib mereferensikan `albumId` yang benar-benar ada di `/albums/{albumId}`.
7. RSVP di `/events/{eventId}/rsvps/{uid}` wajib mereferensikan `eventId` yang benar-benar ada di `/events/{eventId}`.
8. Pesan obrolan di `/chatMessages/{messageId}` hanya menyimpan `ciphertext` terenkripsi (AES-GCM-256) + `iv` + metadata pengirim. Kanal `pengurus` hanya dapat diakses oleh `isAdmin()`.
9. Notifikasi di `/notifications/{notificationId}` pada `allow list` dibatasi secara ketat berdasarkan `targetScope` (`all`, `admins` + `isAdmin()`, atau `user` + `targetUid == request.auth.uid`).
10. Semua timestamp (`createdAt`, `updatedAt`) wajib sama dengan `request.time`.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Self-Admin Escalation**: User biasa menulis `/admins/{uid}` dengan `{ role: "ketua" }`.
2. **Unverified Admin Spoof**: Token dengan `email: "achmadkosyiem@gmail.com"` tetapi `email_verified: false` mencoba menulis `/settings/security`.
3. **Direct Member Injection**: Non-admin mencoba `create` langsung di `/familyMembers/m999`.
4. **Status Shortcutting on Request**: Non-admin membuat `/memberRequests/r1` dengan `status: "approved"`.
5. **Shadow Update on Profile**: User mengubah `/users/{uid}` dan menyelipkan field tersembunyi `isAdmin: true`.
6. **PII Leak Attempt**: User B mencoba `get` `/users/userA/private/contact`.
7. **Orphan Photo Write**: User membuat `/photos/p1` dengan `albumId: "non-existent-album"`.
8. **Orphan RSVP Write**: User membuat `/events/missing-event/rsvps/{uid}`.
9. **Pengurus Chat Eavesdropping**: Non-admin membaca `list` `/chatMessages` dengan `channel: "pengurus"`.
10. **Fake Timestamp**: User membuat `/events/e1` dengan `createdAt` masa lalu/palsu bukan `request.time`.
11. **Value Poisoning on Member Update**: User yang tertaut ke `familyMembers/m1` mencoba mengganti `linkedUid` atau `createdBy` atau mengirim string `bio` > 600 karakter.
12. **ID Poisoning**: Attacker mencoba menulis dokumen dengan ID `../../bad id$$$`.
