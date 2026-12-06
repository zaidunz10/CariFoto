// Short visible text for search engines and new visitors. Google ranks on what is
// on the page, not on the meta keywords tag, so the main search terms live here.
const LOCATIONS = [
  "Ciwidey",
  "Lembang",
  "Cijapati",
  "Soroja",
  "Ciater Subang",
  "Kuningan",
];

export default function HomeSeoText() {
  return (
    <section
      aria-labelledby="tentang-carifotoku"
      className="mt-10 border-t border-[#302A3A] pt-6 text-xs leading-relaxed text-[#8E85A0] sm:text-sm"
    >
      <h2
        id="tentang-carifotoku"
        className="text-sm font-bold text-[#D9CBFF] sm:text-base"
      >
        CariFotoku: cari foto motoran, sunmori &amp; satmori
      </h2>
      <p className="mt-2">
        Habis sunmori atau satmori dan kepotret fotografer di jalan? Di
        CariFotoku kamu bisa cari foto motoran kamu dari sesi hunting foto di{" "}
        {LOCATIONS.join(", ")}, dan lokasi lainnya. Cari lewat plat nomor, model
        motor, atau warna jaket, lalu unduh foto HD atau chat langsung
        fotografernya.
      </p>
      <p className="mt-2">
        Cari foto Ciwidey, foto sunmori Lembang, foto satmori Cijapati, dan foto
        hunting motor lainnya, semuanya di satu tempat: carifotoku.com.
      </p>
    </section>
  );
}
