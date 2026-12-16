
const form = document.getElementById("predictionForm");
const result = document.getElementById("result");
const priceResult = document.getElementById("priceResult");
const resultMessage = document.getElementById("resultMessage");

form.addEventListener("submit", async function(event) {
    event.preventDefault();

    const LB = Number(document.getElementById("LB").value);
    const LT = Number(document.getElementById("LT").value);
    const KT = Number(document.getElementById("KT").value);
    const KM = Number(document.getElementById("KM").value);
    const GRS = Number(document.getElementById("GRS").value);

    if (LT <= 0 || LB <= 0) {
        alert("Luas bangunan dan luas tanah harus lebih dari 0.");
        return;
    }

    const dataRumah = {
        LB: LB,
        LT: LT,
        KT: KT,
        KM: KM,
        GRS: GRS
    };

    const button = form.querySelector("button");
    button.disabled = true;
    button.textContent = "Memproses Prediksi...";

    try {
        const response = await fetch(
            "http://127.0.0.1:8000/prediksi",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(dataRumah)
            }
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.detail || "Prediksi gagal dilakukan.");
        }

        priceResult.textContent = new Intl.NumberFormat(
            "id-ID",
            {
                style: "currency",
                currency: "IDR",
                maximumFractionDigits: 0
            }
        ).format(data.prediksi_harga);

        resultMessage.textContent =
            "Estimasi berhasil dihitung menggunakan model XGBoost.";

        result.classList.remove("hidden");

    } catch (error) {
        result.classList.remove("hidden");
        priceResult.textContent = "Prediksi gagal";
        resultMessage.textContent = error.message;

    } finally {
        button.disabled = false;
        button.textContent = "Prediksi Harga Rumah";
    }
});


// Mengambil statistik dari API HomeValue
async function loadStatistics() {
    try {
        const response = await fetch(
            "http://127.0.0.1:8000/statistik"
        );

        if (!response.ok) {
            throw new Error("Gagal mengambil data statistik");
        }

        const data = await response.json();

        // Format angka Rupiah
        function formatRupiah(nilai) {
            return new Intl.NumberFormat("id-ID", {
                style: "currency",
                currency: "IDR",
                maximumFractionDigits: 0
            }).format(nilai);
        }

        // Menampilkan data statistik
        document.getElementById("totalData").textContent =
            data.total_data.toLocaleString("id-ID");

        document.getElementById("rataHarga").textContent =
            formatRupiah(data.rata_rata_harga);

        document.getElementById("hargaTerendah").textContent =
            formatRupiah(data.harga_terendah);

        document.getElementById("hargaTertinggi").textContent =
            formatRupiah(data.harga_tertinggi);

        document.getElementById("rataLB").textContent =
            data.rata_rata_lb.toFixed(1) + " m²";

        document.getElementById("rataLT").textContent =
            data.rata_rata_lt.toFixed(1) + " m²";

    } catch (error) {
        console.error("Statistik error:", error);

        document.querySelectorAll(".stat-card h3").forEach(item => {
            item.textContent = "Gagal memuat";
        });
    }
}

// Menjalankan fungsi saat halaman dibuka
loadStatistics();


// Menampilkan grafik distribusi harga rumah
async function loadPriceChart() {
    try {
        const response = await fetch(
            "http://127.0.0.1:8000/distribusi-harga"
        );

        if (!response.ok) {
            throw new Error("Gagal mengambil data grafik");
        }

        const data = await response.json();

        const ctx = document.getElementById("priceChart");

        new Chart(ctx, {
            type: "bar",
            data: {
                labels: data.labels,
                datasets: [{
                    label: "Jumlah Rumah",
                    data: data.jumlah,
                    backgroundColor: [
                        "#93c5fd",
                        "#60a5fa",
                        "#3b82f6",
                        "#2563eb",
                        "#1e40af"
                    ],
                    borderRadius: 8,
                    borderSkipped: false
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        display: false
                    },
                    title: {
                        display: true,
                        text: "Jumlah Rumah Berdasarkan Kelompok Harga"
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        ticks: {
                            precision: 0
                        },
                        title: {
                            display: true,
                            text: "Jumlah Rumah"
                        }
                    },
                    x: {
                        title: {
                            display: true,
                            text: "Kelompok Harga"
                        }
                    }
                }
            }
        });

    } catch (error) {
        console.error("Grafik error:", error);
    }
}

loadPriceChart();


// =====================================
// BATCH PREDICTION - UPLOAD CSV
// =====================================

const batchForm = document.getElementById("batchForm");
const csvFile = document.getElementById("csvFile");
const batchResult = document.getElementById("batchResult");
const batchMessage = document.getElementById("batchMessage");
const batchDetail = document.getElementById("batchDetail");
const downloadBatch = document.getElementById("downloadBatch");

let batchDownloadUrl = null;

batchForm.addEventListener("submit", async function(event) {
    event.preventDefault();

    const file = csvFile.files[0];

    if (!file) {
        alert("Silakan pilih file CSV terlebih dahulu.");
        return;
    }

    if (!file.name.toLowerCase().endsWith(".csv")) {
        alert("File harus berformat CSV.");
        return;
    }

    const formData = new FormData();
    formData.append("file", file);

    const button = batchForm.querySelector("button");

    button.disabled = true;
    button.textContent = "Memproses Data...";

    batchResult.classList.remove("hidden");
    downloadBatch.classList.add("hidden");
    batchMessage.textContent = "Sedang memproses file CSV...";
    batchDetail.textContent = "";

    if (batchDownloadUrl) {
        URL.revokeObjectURL(batchDownloadUrl);
        batchDownloadUrl = null;
    }

    try {
        const response = await fetch(
            "http://127.0.0.1:8000/prediksi-batch",
            {
                method: "POST",
                body: formData
            }
        );

        if (!response.ok) {
            const errorData = await response.json();
            throw new Error(
                errorData.detail || "Gagal memproses file CSV."
            );
        }

        const hasilFile = await response.blob();

        batchDownloadUrl = URL.createObjectURL(hasilFile);

        downloadBatch.href = batchDownloadUrl;
        downloadBatch.classList.remove("hidden");

        batchMessage.textContent = "Prediksi Berhasil!";
        batchDetail.textContent =
            "File CSV berhasil diproses. Silakan unduh hasil prediksi.";

    } catch (error) {
        batchMessage.textContent = "Prediksi Gagal";
        batchDetail.textContent = error.message;

    } finally {
        button.disabled = false;
        button.textContent = "Proses Prediksi CSV";
    }
});
