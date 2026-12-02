'use strict';

import { QueryInterface } from 'sequelize';

export const up = async (queryInterface: QueryInterface) => {
  // Catatan: CREATE INDEX CONCURRENTLY di PostgreSQL wajib dijalankan
  // satu per satu di luar blok transaksi (tanpa transaction wrapper)
  // agar tidak memicu table lock pada tabel produksi berukuran besar.
  await queryInterface.sequelize.query(`
    CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_absen_kelas_tanggal_lokasi
    ON public.absen_kelas_santri (tanggal DESC, id_lokasi)
    WHERE is_deleted = false AND deleted_at IS NULL;
  `);

  await queryInterface.sequelize.query(`
    CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_absen_kelas_id_jurnal
    ON public.absen_kelas_santri (id_jurnal)
    WHERE id_jurnal IS NOT NULL AND is_deleted = false AND deleted_at IS NULL;
  `);

  await queryInterface.sequelize.query(`
    ANALYZE public.absen_kelas_santri;
  `);
};

export const down = async (queryInterface: QueryInterface) => {
  await queryInterface.sequelize.query(`
    DROP INDEX CONCURRENTLY IF EXISTS public.idx_absen_kelas_id_jurnal;
  `);

  await queryInterface.sequelize.query(`
    DROP INDEX CONCURRENTLY IF EXISTS public.idx_absen_kelas_tanggal_lokasi;
  `);
};
