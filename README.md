# Haber Kuşu

WhatsApp'ta herkes aynı listede, en son yazan en üstte. Annenin mesajı da ders grubunun sohbeti de aynı değerde görünür. Haber Kuşu sıralamayı tersine çevirir: önce senin için önemli kişiler, önemli haberler ve seçtiğin klasör gelir, gerisi arkada bekler.

![Cevap bekleyenler ekranı](docs/ekran.png)

## Ne yapar

- **Cevap bekleyenler:** Sana soru soran, bir şey isteyen veya önemli haber veren mesajları tek sayfada toplar. Sıralamayı kendin değiştirebilirsin.
- **Yıldız ve klasör:** Önemli kişileri yıldızlarsın, aynı işteki kişileri ve grupları bir klasörde toplarsın.
- **Kişiye özel bağlam:** Her sohbetin kendi notları, hafızası, yapılacakları, takvimi ve dosyaları vardır.
- **Bildirim:** Telefonuna yalnız seçtiklerin haber verir.
- **Fotoğraf ve dosyalar:** Bütün sohbetlerdeki görseller ve belgeler tek yerde aranır.

"Önemli haber" ve "cevap bekliyor" ayrımı, bu bilgisayarda çalışan Türkçe kurallarla yapılır. Kural bazen yanılır; bu yüzden kesin konuşmaz, "olabilir" der.

## Denemek için

Node.js 22.13 veya üstü gerekir. WhatsApp hesabı gerekmez, sohbetlerin hepsi uydurmadır.

```bash
npm install
npm run build
npm run demo
```

Sonra tarayıcıda http://localhost:3420 adresini aç. Kapatmak için `Ctrl+C`.

Aynı deneme sunucusuz da çalışır: `npm run build:demo` komutu `dist/demo` klasörüne, herhangi bir statik sunucudan açılabilen bir sayfa yazar. Uygulamanın sunucu kodu bu sayfada tarayıcının içinde çalışır, yapılanlar kaydedilmez.

## Kendi WhatsApp'ınla kullanmak

> [!WARNING]
> Bağlantı, WhatsApp'ın resmî olmayan [Baileys](https://github.com/WhiskeySockets/Baileys) kütüphanesiyle kurulur. WhatsApp böyle kullanılan hesapları kapatabilir. Riski kabul etmiyorsan yalnız denemeyi kullan.

```bash
npm install
npm run build
npm start
```

http://localhost:3420 adresinde çıkan kodu telefonundan okut: WhatsApp → Bağlı cihazlar → Cihaz bağla.

Ayarlar [.env.example](.env.example) dosyasında açıklanıyor.

### Telefona bildirim

Tarayıcılar bildirime yalnız `https` adreste izin verir. Bu bilgisayardaki uygulamayı telefondan açmak için önüne giriş denetimi olan bir `https` adres koyman gerekir. iPhone'da ayrıca sayfanın ana ekrana eklenmesi gerekir (iOS 16.4 ve üstü).

## Gizlilik

- Mesajlar, dosyalar ve WhatsApp oturumu yalnız `data/` klasöründe durur. Bu klasör hesabına erişim verir; kimseyle paylaşma. Git'e girmez.
- **Giriş şifresi yoktur.** Bu yüzden uygulama yalnız çalıştığı bilgisayardan açılır. `HOST` değerini değiştirirsen o adrese ulaşan herkes mesajlarını okuyabilir.
- Yapay zekâ kapalı gelir. Anahtar girersen taslak, özet ve analiz istediğinde ilgili mesajlar o servise gönderilir.
- Bildirimler Google, Apple, Mozilla veya Microsoft'un servisinden şifreli geçer.

## Kod

| Klasör | İçinde |
| --- | --- |
| `server/` | Express API, SQLite, WhatsApp bağlantısı, bildirimler |
| `shared/` | Sunucu ile arayüzün ortak kuralları (`asks.ts`: mesaj cevap bekliyor mu, önemli mi) |
| `src/` | React arayüzü |
| `demo/` | Tarayıcıda çalışan deneme ve uydurma dosyalar |

```bash
npm test
```

Testler geçici bir veritabanı kullanır, WhatsApp'a ve ağa dokunmaz.

## Eksikler

- Tek kişiliktir, hesap sistemi yoktur.
- WhatsApp eski mesajların hepsini vermeyebilir; geçmiş eksik kalabilir.
- Kurallar yalnız Türkçe için yazıldı.
