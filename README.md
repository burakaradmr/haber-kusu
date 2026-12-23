# Haber Kuşu

WhatsApp'ta herkes aynı listede, en son yazan en üstte. Annenin mesajı da ders grubunun sohbeti de aynı değerde görünür. Haber Kuşu sıralamayı tersine çevirir: önce senin için önemli kişiler, önemli haberler ve seçtiğin klasör gelir, gerisi arkada bekler.

**[Kurmadan dene](https://burakaradmr.github.io/haber-kusu/)** · Kişiler ve mesajlar uydurma, WhatsApp hesabı gerekmez, yaptıkların kaydedilmez.

![Cevap bekleyenler: önce sınav iptali haberi, sonra yıldızlı kişiler, sonra klasör](docs/ekran.png)

## Ne yapar

- **Cevap bekleyenler:** Sana soru soran, bir şey isteyen veya önemli haber veren mesajları tek sayfada toplar. Sıralamayı kendin değiştirebilirsin.
- **Yıldız ve klasör:** Önemli kişileri yıldızlarsın, aynı işteki kişileri ve grupları bir klasörde toplarsın.
- **Kişiye özel bağlam:** Her sohbetin kendi notları, hafızası, yapılacakları, takvimi ve dosyaları vardır.
- **Bildirim:** Telefonuna yalnız seçtiklerin haber verir.
- **Fotoğraf ve dosyalar:** Bütün sohbetlerdeki görseller ve belgeler tek yerde aranır.

### Telefonda

![Telefonda cevap bekleyenler, yıldızlı kişiden gelen bildirim ve sohbet](docs/telefon.png)

### Klasör

Aynı iş için ayrı ayrı konuştuğun kişiler tek sayfada: kim cevap bekliyor, hangi karar alındı, kim ne yazdı.

![Sergi ekibi klasörü: cevap bekleyenler, kararlar ve bütün konuşmalar](docs/klasor.png)

### Fotoğraf ve dosyalar

![Bütün sohbetlerdeki fotoğraflar](docs/dosyalar.png)

## Nasıl karar veriyor

"Önemli haber" ve "cevap bekliyor" ayrımı, uygulamanın içindeki Türkçe kurallarla yapılır. Kural bazen yanılır; bu yüzden kesin konuşmaz, "olabilir" der.

## Kendi bilgisayarında denemek

Node.js 22.13 veya üstü gerekir. Sohbetler yine uydurmadır.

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
