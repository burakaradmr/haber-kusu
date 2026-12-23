# Haber Kuşu

WhatsApp'ta herkes aynı listede, en son yazan en üstte. Annenin mesajı da ders grubunun sohbeti de aynı değerde görünür. Haber Kuşu sıralamayı tersine çevirir: önce senin için önemli kişiler, önemli haberler ve seçtiğin klasör gelir, gerisi arkada bekler.

**[Kurmadan dene](https://burakaradmr.github.io/haber-kusu/)** · Kişiler ve mesajlar uydurma, WhatsApp hesabı gerekmez, yaptıkların kaydedilmez.

![Cevap bekleyenler: önce sınav iptali haberi, sonra yıldızlı kişiler, sonra klasör](docs/ekran.png)

## Öne çıkarma

"Cevap bekleyenler" sayfası cevap yazmadığın herkesi gösterir, ama senin belirlediğin sırayla:

1. **Önemli mesajlar:** Kimden gelirse gelsin. Acil durum, iptal, saat değişikliği, bugün yetişmesi gereken iş, gelmeyen ödeme gibi. Grupta altına onlarca mesaj yazılsa da haberin kendisi, kimin yazdığı ve ne zaman yazdığı üstte kalır.
2. **Yıldızlı kişiler**
3. **Klasörler**
4. **Diğerleri**

**Öncelik sırası sabit değildir.** "Sırala" penceresinde satırları sürükleyip kendi sıranı kurarsın: annen her şeyin üstünde, iş klasörü en altta olabilir. Telefon ve bilgisayar aynı sırayı görür.

| Öncelik sırası | Sağ tık menüsü (telefonda basılı tut) |
| --- | --- |
| ![Önce kim görünsün: önemli mesajlar, yıldızlılar, klasör ve diğerleri sürüklenerek sıralanıyor](docs/sira.png) | ![Bir sohbetin menüsü: okundu say, yapılacak ekle, yıldız, sıra, dosyalar, not, ad, klasör](docs/menu.png) |

Cevap yazınca sohbet listeden kalkar. Yazmana gerek yoksa "Halledildi" dersin. "Tamam", "sağ ol" gibi konuşmayı kapatan mesajlar listeye girmez.

## Bütün özellikler

**Sohbetler**
- Yazıştığın kişiler kendiliğinden gelir, grupları sen eklersin. İstemediğin kişiye "Takip etme" dersin.
- Cevabını buradan yazarsın, WhatsApp'tan gider.
- Bir mesajı **önemli** işaretler ya da **yapılacağa** çevirirsin.
- Ada göre arar; klasöre, okunma ve cevap durumuna, kişi/grup oluşuna, zamana ve işarete göre süzersin.
- Sohbetin adını burada değiştirebilirsin, WhatsApp'taki adı aynı kalır.

**Kişiye özel bağlam**
- **Not:** "Resmi yaz, geç cevap verilmesini sevmiyor" gibi. Kişi yazınca mesajının yanında görünür.
- **Nasıl yazışıyor:** Samimi mi resmî mi, kısa mı yazıyor? Dayandığı mesajlarla birlikte gösterir.
- **Hafıza:** Mesajlardaki istek, söz, karar, değişiklik ve tercihleri ayırır.
- **Takvim ve dosyalar:** Her sohbetin kendi toplantıları, teslim tarihleri ve dosyaları.
- **Eski mesajlar:** Telefondan istenir ya da WhatsApp'ın dışa aktardığı TXT/ZIP dosyasından eklenir.

![Kişi bilgisi: nasıl yazıştığı, dayandığı mesajlar ve senin notun](docs/kisi.png)

**Klasör**
- Aynı iş için ayrı ayrı konuştuğun kişiler ve gruplar tek sayfada: kim cevap bekliyor, hangi karar alındı, sen ne söz verdin.
- İki kişi aynı iş için farklı gün söylediyse uyarır.

![Sergi ekibi klasörü: cevap bekleyenler, kararlar ve bütün konuşmalar](docs/klasor.png)

**Yapılacaklar**
- Bütün sohbetlerden çıkan işler tek listede: açık, yapılıyor, bitti. Son tarih ve öncelik eklenir.
- İşe basınca hangi mesajdan çıktığı yanında açılır.

![Yapılacaklar listesi ve işin çıktığı mesaj](docs/yapilacak.png)

**Fotoğraf ve dosyalar**
- Bütün sohbetlerdeki görseller ve belgeler tek yerde aranır, süzülür, indirilir.

![Bütün sohbetlerdeki fotoğraflar](docs/dosyalar.png)

**Bildirim**
- Telefonuna yalnız seçtiklerin haber verir. Başlangıçta yıldızlılar ve önemli haberler açıktır; iş ve okul haberleri, klasörler ve diğer herkes kapalıdır.
- Peş peşe gelen mesajlar telefonu durmadan öttürmez, az önce cevap yazdığın kişi için bildirim gelmez.
- WhatsApp bağlantısı koparsa onu da haber verir.

![Bildirim ayarları: kim yazınca haber verilsin](docs/bildirim.png)

**Yapay zekâ (isteğe bağlı, kapalı gelir)**
- Okunmamış mesajları özetler, notunu ve konuşmayı dikkate alarak cevap taslağı yazar. Taslağı sen okumadan hiçbir şey gönderilmez.

**Telefon ve bilgisayar**
- İkisinde de aynı uygulama çalışır, telefonda ana ekrana eklenir. Koyu görünümü vardır.

![Telefonda cevap bekleyenler, yıldızlı kişiden gelen bildirim ve sohbet](docs/telefon.png)

## Nasıl karar veriyor

"Önemli" ve "cevap bekliyor" ayrımı, uygulamanın içindeki Türkçe kurallarla yapılır; mesajlar bunun için hiçbir yere gönderilmez. Kurallar tek kelimeye değil, neyin ne olduğuna bakar:

| Önemli | Sıradan |
| --- | --- |
| Ahmet abiyi kaybettik | Maçı kaybettik |
| Toplantı yarın 10'a alındı | Maç 9'a alındı |
| Site çöktü | Oyun çöktü |
| Beni işten çıkardılar | İşten çıkarken ekmek al |

Yine de bazen yanılır. Bu yüzden kesin konuşmaz, "önemli haber olabilir" der ve hiçbir mesajı gizlemez, yalnız sırasını değiştirir.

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
