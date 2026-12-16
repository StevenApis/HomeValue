from fastapi.middleware.cors import CORSMiddleware
from fastapi import FastAPI
from pydantic import BaseModel
import joblib
import pandas as pd
import io
from fastapi import UploadFile, File, HTTPException
from fastapi.responses import StreamingResponse

# Membuat aplikasi FastAPI
app = FastAPI(
    title="HomeValue API",
    description="API Prediksi Harga Rumah Jakarta Selatan",
    version="1.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"]
)

# Memuat model XGBoost
from xgboost import XGBRegressor

model = XGBRegressor()
model.load_model("homevalue_xgboost.json")

features = [
    "LB",
    "LT",
    "KT",
    "KM",
    "GRS",
    "rasio_bangunan",
    "total_kamar"
]


# Struktur input data
class DataRumah(BaseModel):
    LB: float
    LT: float
    KT: int
    KM: int
    GRS: int


# Halaman utama API
@app.get("/")
def home():
    return {
        "message": "HomeValue API berhasil dijalankan"
    }


# Endpoint prediksi harga rumah
@app.post("/prediksi")
def prediksi(data: DataRumah):

    input_data = pd.DataFrame([{
        "LB": data.LB,
        "LT": data.LT,
        "KT": data.KT,
        "KM": data.KM,
        "GRS": data.GRS
    }])

    # Feature engineering sesuai proses training
    input_data["rasio_bangunan"] = input_data["LB"] / input_data["LT"]
    input_data["total_kamar"] = input_data["KT"] + input_data["KM"]

    input_data = input_data[features]

    # Prediksi dalam skala log
    hasil_log = model.predict(input_data)

    # Mengembalikan ke skala Rupiah
    hasil_harga = float(pd.Series(hasil_log).map(
        lambda x: __import__("numpy").expm1(x)
    )[0])

    return {
        "status": "success",
        "prediksi_harga": round(hasil_harga, 2),
        "mata_uang": "IDR"
    }


from pathlib import Path

@app.get("/statistik")
def statistik():

    # Membaca dataset rumah
    lokasi_file = Path(__file__).resolve().parent / "DATA RUMAH.xlsx"
    df_statistik = pd.read_excel(lokasi_file)

    return {
        "total_data": int(len(df_statistik)),
        "rata_rata_harga": float(df_statistik["HARGA"].mean()),
        "harga_terendah": float(df_statistik["HARGA"].min()),
        "harga_tertinggi": float(df_statistik["HARGA"].max()),
        "rata_rata_lb": float(df_statistik["LB"].mean()),
        "rata_rata_lt": float(df_statistik["LT"].mean())
    }


@app.get("/distribusi-harga")
def distribusi_harga():

    lokasi_file = Path(__file__).resolve().parent / "DATA RUMAH.xlsx"
    df = pd.read_excel(lokasi_file)

    batas_harga = [
        0,
        1_000_000_000,
        3_000_000_000,
        5_000_000_000,
        10_000_000_000,
        float("inf")
    ]

    kategori = [
        "Di bawah 1 Miliar",
        "1 - 3 Miliar",
        "3 - 5 Miliar",
        "5 - 10 Miliar",
        "Di atas 10 Miliar"
    ]

    kelompok = pd.cut(
        df["HARGA"],
        bins=batas_harga,
        labels=kategori,
        right=False
    )

    jumlah = kelompok.value_counts(sort=False)

    return {
        "labels": kategori,
        "jumlah": [int(x) for x in jumlah.values]
    }


@app.post("/prediksi-batch")
async def prediksi_batch(file: UploadFile = File(...)):

    # Memastikan file CSV
    if not file.filename.lower().endswith(".csv"):
        raise HTTPException(
            status_code=400,
            detail="File harus berformat CSV"
        )

    try:
        isi_file = await file.read()
        df_batch = pd.read_csv(io.BytesIO(isi_file))

        # Kolom wajib
        kolom_wajib = ["LB", "LT", "KT", "KM", "GRS"]

        if not all(kolom in df_batch.columns for kolom in kolom_wajib):
            raise HTTPException(
                status_code=400,
                detail="CSV harus memiliki kolom LB, LT, KT, KM, dan GRS"
            )

        if df_batch.empty:
            raise HTTPException(
                status_code=400,
                detail="File CSV tidak memiliki data"
            )

        # Memastikan data numerik
        for kolom in kolom_wajib:
            df_batch[kolom] = pd.to_numeric(
                df_batch[kolom],
                errors="coerce"
            )

        if df_batch[kolom_wajib].isnull().any().any():
            raise HTTPException(
                status_code=400,
                detail="Terdapat data kosong atau bukan angka"
            )

        if (df_batch["LT"] <= 0).any() or (df_batch["LB"] <= 0).any():
            raise HTTPException(
                status_code=400,
                detail="Luas bangunan dan tanah harus lebih dari 0"
            )

        if (df_batch[["KT", "KM", "GRS"]] < 0).any().any():
            raise HTTPException(
                status_code=400,
                detail="Jumlah kamar dan garasi tidak boleh negatif"
            )

        # Feature engineering
        input_data = df_batch[kolom_wajib].copy()

        input_data["rasio_bangunan"] = (
            input_data["LB"] / input_data["LT"]
        )

        input_data["total_kamar"] = (
            input_data["KT"] + input_data["KM"]
        )

        input_data = input_data[features]

        # Prediksi harga
        hasil_log = model.predict(input_data)
        df_batch["PREDIKSI_HARGA"] = pd.Series(
            __import__("numpy").expm1(hasil_log),
            index=df_batch.index
        )

        # Membuat file hasil CSV
        output = io.StringIO()
        df_batch.to_csv(output, index=False)

        file_output = io.BytesIO(
            output.getvalue().encode("utf-8-sig")
        )

        return StreamingResponse(
            file_output,
            media_type="text/csv",
            headers={
                "Content-Disposition":
                'attachment; filename="hasil_prediksi_homevalue.csv"'
            }
        )

    except HTTPException:
        raise

    except Exception as error:
        raise HTTPException(
            status_code=400,
            detail=f"Gagal memproses CSV: {str(error)}"
        )
