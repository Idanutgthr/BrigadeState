"use client";

import { Camera, Check, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";

export interface ProfileUser {
  username: string;
  displayName: string;
  bio: string;
  avatarColor: string;
  initials: string;
  avatarMediaId?: string;
  createdAt: number;
}

interface SecondChatProfileModalProps {
  open: boolean;
  user: ProfileUser;
  onClose: () => void;
  onUpdated: (updated: ProfileUser) => void;
}

export function SecondChatProfileModal({
  open,
  user,
  onClose,
  onUpdated,
}: SecondChatProfileModalProps) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [bio, setBio] = useState(user.bio);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setDisplayName(user.displayName);
      setBio(user.bio);
      setAvatarFile(null);
      setError(null);
      if (avatarPreview) {
        URL.revokeObjectURL(avatarPreview);
        setAvatarPreview(null);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, user.username, user.displayName, user.bio]);

  useEffect(() => {
    return () => {
      if (avatarPreview) URL.revokeObjectURL(avatarPreview);
    };
  }, [avatarPreview]);

  if (!open) return null;

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      setError("Ukuran foto profil maksimal 4 MB.");
      return;
    }
    if (!file.type.startsWith("image/")) {
      setError("Pilih file gambar (JPG, PNG, WEBP, atau GIF).");
      return;
    }
    if (avatarPreview) URL.revokeObjectURL(avatarPreview);
    setError(null);
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      setError("Nama tampilan tidak boleh kosong.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("displayName", displayName.trim());
      formData.append("bio", bio.trim());
      if (avatarFile) {
        formData.append("avatar", avatarFile);
      }

      const res = await fetch("/api/secondchat/profile", {
        method: "PATCH",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.user) {
        setError(data.error ?? "Gagal menyimpan profil.");
        return;
      }
      onUpdated(data.user);
      onClose();
    } catch {
      setError("Koneksi terputus saat menyimpan profil.");
    } finally {
      setSaving(false);
    }
  };

  const currentAvatarSrc =
    avatarPreview ??
    (user.avatarMediaId ? `/api/secondchat/media/${user.avatarMediaId}` : null);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl border border-[#2a3942] bg-[#111b21] p-6 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-white">Profil Saya</h3>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#8696a0] hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="mt-5 space-y-4">
          {/* Avatar Picker */}
          <div className="flex flex-col items-center">
            <div className="relative">
              <div
                className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-full text-2xl font-bold text-white shadow-lg border-2 border-[#2a3942]"
                style={{ backgroundColor: user.avatarColor }}
              >
                {currentAvatarSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={currentAvatarSrc}
                    alt={user.displayName}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  user.initials
                )}
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                title="Ganti foto profil"
                className="absolute bottom-0 right-0 flex h-8 w-8 items-center justify-center rounded-full bg-[#00a884] text-[#111b21] shadow-md transition hover:bg-[#06cf9c] cursor-pointer"
              >
                <Camera className="h-4 w-4" />
              </button>
            </div>
            <span className="mt-2 text-xs text-[#8696a0]">@{user.username}</span>
          </div>

          <div>
            <label className="mb-1 block text-xs text-[#00a884]">
              Nama Tampilan
            </label>
            <input
              type="text"
              maxLength={40}
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded-xl border border-[#2a3942] bg-[#202c33] px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#00a884]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-[#00a884]">Bio / Info</label>
            <textarea
              rows={2}
              maxLength={120}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Tulis bio Anda..."
              className="w-full resize-none rounded-xl border border-[#2a3942] bg-[#202c33] px-3.5 py-2.5 text-sm text-white placeholder-[#8696a0] outline-none focus:border-[#00a884]"
            />
          </div>

          {error && <p className="text-xs text-red-400">{error}</p>}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#2a3942] px-4 py-2 text-xs font-medium text-[#aebac1] hover:bg-white/5 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#00a884] px-5 py-2 text-xs font-semibold text-[#111b21] hover:bg-[#06cf9c] disabled:opacity-50 cursor-pointer"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              <span>Simpan</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
