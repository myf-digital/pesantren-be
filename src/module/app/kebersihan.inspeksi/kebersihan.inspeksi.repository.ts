'use strict';

import { Op, Sequelize, QueryTypes } from 'sequelize';
import Model from './kebersihan.inspeksi.model';
import Pegawai from '../pegawai/pegawai.model';
import Cabang from '../cabang/cabang.model';
import Lokasi from '../location/location.model';
import JadwalInspeksiKebersihan from '../jadwal.inspeksi.kebersihan/jadwal.inspeksi.kebersihan.model';
import KebersihanTemuan from '../kebersihan.temuan/kebersihan.temuan.model';
import { rawQuery } from '../../../helpers/rawQuery';
import moment from 'moment';
import { getUserContextData } from '../../../context/userContext';
import { TIMEZONE } from '../../../utils/constant';

// Syarat SQL "slot sudah lewat", dipakai bersama oleh laporan, dashboard, dan monitoring.
// Butuh replacement :timezone. Slot tanpa jam dianggap selesai di akhir hari, dan slot
// yang melewati tengah malam (mis. 22:00 - 02:00) selesai keesokan harinya.
export const slotSudahLewatSql = (tanggal: string, slot: string) => `
            (NOW() AT TIME ZONE :timezone) >= CASE
                WHEN ${slot}.jam_selesai IS NULL
                  THEN ${tanggal} + INTERVAL '1 day'
                WHEN ${slot}.jam_selesai <= ${slot}.jam_mulai
                  THEN ${tanggal} + ${slot}.jam_selesai + INTERVAL '1 day'
                ELSE ${tanggal} + ${slot}.jam_selesai
            END`;

export default class Repository {
  public list(data: any) {
    let query: any = {
      order: [['created_at', 'DESC']],
    };

    if (data?.kode_slot != '') {
      query = {
        ...query,
        where: {
          kode_slot: { [Op.eq]: data?.kode_slot },
        },
      };
    }

    const userContext = getUserContextData();
    if (userContext && userContext?.id_cabang) {
      query.where = {
        ...query.where,
        id_cabang: userContext?.id_cabang,
      };
    }

    return Model.findAll({
      ...query,
      include: [
        {
          model: Cabang,
          as: 'cabang',
          required: false,
          attributes: ['id_cabang', 'nama_cabang'],
        },
        {
          model: Lokasi,
          as: 'lokasi',
          required: false,
          attributes: ['id_lokasi', 'nama_lokasi'],
        },
        {
          model: JadwalInspeksiKebersihan,
          as: 'jadwal_inspeksi_kebersihan',
          required: false,
          attributes: ['id_jadwal', 'hari'],
        },
        {
          model: Pegawai,
          as: 'pegawai',
          required: false,
          attributes: ['id_pegawai', 'nama_lengkap'],
        },
        {
          model: KebersihanTemuan,
          as: 'temuans',
          required: false,
          attributes: [
            'id_temuan',
            'kategori',
            'deskripsi',
            'tingkat',
            'perlu_tindak_lanjut',
            'foto_path',
            'created_at',
          ],
        },
      ],
    });
  }

  public index(data: any) {
    let where: any = {};

    // Filter keyword
    if (data?.keyword) {
      const keyword = `%${data.keyword.toLowerCase()}%`;
      where[Op.or] = [
        Sequelize.where(
          Sequelize.fn(
            'LOWER',
            Sequelize.cast(
              Sequelize.col('KebersihanInspeksi.kode_slot'),
              'TEXT'
            )
          ),
          {
            [Op.like]: keyword,
          }
        ),
        Sequelize.where(
          Sequelize.fn(
            'LOWER',
            Sequelize.col('KebersihanInspeksi.catatan_umum')
          ),
          {
            [Op.like]: keyword,
          }
        ),
        Sequelize.where(
          Sequelize.fn('LOWER', Sequelize.col('cabang.nama_cabang')),
          {
            [Op.like]: keyword,
          }
        ),
        Sequelize.where(
          Sequelize.fn('LOWER', Sequelize.col('lokasi.nama_lokasi')),
          {
            [Op.like]: keyword,
          }
        ),
        Sequelize.where(
          Sequelize.fn('LOWER', Sequelize.col('pegawai.nama_lengkap')),
          {
            [Op.like]: keyword,
          }
        ),
      ];
    }

    // Filter status
    if (data?.status) {
      where.status_kondisi = data.status;
    }

    // Filter cabang
    if (data?.id_cabang) {
      where.id_cabang = data.id_cabang;
    }

    // Filter lokasi
    if (data?.id_lokasi) {
      where.id_lokasi = data.id_lokasi;
    }

    // Filter tanggal
    if (data?.tanggal_awal && data?.tanggal_akhir) {
      where.tanggal = {
        [Op.between]: [data.tanggal_awal, data.tanggal_akhir],
      };
    } else if (data?.tanggal_awal) {
      where.tanggal = {
        [Op.gte]: data.tanggal_awal,
      };
    } else if (data?.tanggal_akhir) {
      where.tanggal = {
        [Op.lte]: data.tanggal_akhir,
      };
    }

    const userContext = getUserContextData();
    if (userContext && userContext?.id_cabang) {
      where.id_cabang = userContext?.id_cabang;
    }

    let query: any = {
      order: [['created_at', 'DESC']],
      offset: data?.offset,
      limit: data?.limit,
      where,
      distinct: true,
      subQuery: false,
    };

    return Model.findAndCountAll({
      ...query,
      include: [
        {
          model: Cabang,
          as: 'cabang',
          required: false,
          attributes: ['id_cabang', 'nama_cabang'],
        },
        {
          model: Lokasi,
          as: 'lokasi',
          required: false,
          attributes: ['id_lokasi', 'nama_lokasi'],
        },
        {
          model: JadwalInspeksiKebersihan,
          as: 'jadwal_inspeksi_kebersihan',
          required: false,
          attributes: ['id_jadwal', 'hari'],
        },
        {
          model: Pegawai,
          as: 'pegawai',
          required: false,
          attributes: ['id_pegawai', 'nama_lengkap'],
        },
        {
          model: KebersihanTemuan,
          as: 'temuans',
          required: false,
          attributes: [
            'id_temuan',
            'kategori',
            'deskripsi',
            'tingkat',
            'perlu_tindak_lanjut',
            'foto_path',
            'created_at',
            'status',
            'foto_path_tindakan',
          ],
        },
      ],
    });
  }

  public detail(condition: any) {
    return Model.findOne({
      where: {
        ...condition,
      },
      include: [
        {
          model: Cabang,
          as: 'cabang',
          required: false,
          attributes: ['id_cabang', 'nama_cabang'],
        },
        {
          model: Lokasi,
          as: 'lokasi',
          required: false,
          attributes: ['id_lokasi', 'nama_lokasi'],
        },
        {
          model: JadwalInspeksiKebersihan,
          as: 'jadwal_inspeksi_kebersihan',
          required: false,
          attributes: ['id_jadwal', 'hari', 'kode_slot'],
        },
        {
          model: Pegawai,
          as: 'pegawai',
          required: false,
          attributes: ['id_pegawai', 'nama_lengkap'],
        },
        {
          model: KebersihanTemuan,
          as: 'temuans',
          required: false,
          attributes: [
            'id_temuan',
            'kategori',
            'deskripsi',
            'tingkat',
            'perlu_tindak_lanjut',
            'foto_path',
            'created_at',
            'status',
            'foto_path_tindakan',
          ],
        },
      ],
    });
  }

  public async create(data: any) {
    return Model.create(data?.payload);
  }

  public update(data: any) {
    return Model.update(data?.payload, {
      where: data?.condition,
      individualHooks: true,
    });
  }

  public delete(data: any) {
    return Model.destroy({
      where: data?.condition,
      individualHooks: true,
    });
  }

  // Sumber data tunggal laporan petugas (tabel, export, modal kalender) dan progres di dashboard.
  // Inspeksi hanya dihitung bila cocok dengan jadwal: petugas, tanggal, dan slot yang sama.
  // status_slot per slot terjadwal:
  // - INSPEKSI       : ada inspeksi yang cocok
  // - TIDAK_INSPEKSI : slot sudah lewat tanpa inspeksi
  // - TERJADWAL      : slot belum lewat dan belum diinspeksi
  private petugasBaseQuery(data: any) {
    const userContext = getUserContextData();
    const idCabang =
      data?.id_cabang !== undefined ? data.id_cabang : userContext?.id_cabang;

    // Tanggal dibaca dalam WIB; default hari ini bila kosong
    const toTanggal = (value: any) =>
      (value ? moment(value) : moment()).tz(TIMEZONE).format('YYYY-MM-DD');

    const replacements: any = {
      startperiod: toTanggal(data?.tanggal_awal),
      endperiod: toTanggal(data?.tanggal_akhir),
      timezone: TIMEZONE,
      ...(idCabang ? { id_cabang: idCabang } : {}),
    };

    const filters: string[] = [];
    if (idCabang) filters.push('AND jik.id_cabang = :id_cabang');
    if (data?.id_petugas) {
      replacements.id_petugas = data.id_petugas;
      filters.push('AND jik.id_petugas = :id_petugas');
    }
    if (data?.keyword) {
      replacements.keyword = `%${String(data.keyword).toLowerCase()}%`;
      filters.push('AND LOWER(p.nama_lengkap) LIKE :keyword');
    }

    const cte = `
    WITH tanggal AS (
        SELECT generate_series(
            DATE :startperiod,
            DATE :endperiod,
            INTERVAL '1 day'
        )::date AS tanggal
    ),
    jadwal AS (
        SELECT DISTINCT
            t.tanggal,
            jik.id_petugas,
            p.nama_lengkap,
            jik.kode_slot,
            msw.jam_mulai,
            msw.jam_selesai,
            (${slotSudahLewatSql('t.tanggal', 'msw')}) AS sudah_lewat
        FROM tanggal t
        JOIN jadwal_inspeksi_kebersihan jik
          ON jik.hari = EXTRACT(ISODOW FROM t.tanggal)
        JOIN pegawai p
          ON p.id_pegawai = jik.id_petugas
        LEFT JOIN master_slot_waktu msw
          ON msw.kode_slot::text = jik.kode_slot::text
        WHERE jik.is_active = true
          AND p.deleted_at IS NULL
          ${filters.join('\n          ')}
    ),
    temuan AS (
        SELECT
            kt.id_inspeksi,
            COUNT(*) AS jumlah_temuan
        FROM kebersihan_temuan kt
        GROUP BY kt.id_inspeksi
    ),
    detail AS (
        SELECT
            j.*,
            ki.id_inspeksi,
            ki.id_lokasi,
            ki.waktu,
            ki.status_kondisi,
            ki.catatan_umum,
            COALESCE(t.jumlah_temuan, 0)::int AS jumlah_temuan,
            CASE
                WHEN ki.id_inspeksi IS NOT NULL THEN 'INSPEKSI'
                WHEN j.sudah_lewat THEN 'TIDAK_INSPEKSI'
                ELSE 'TERJADWAL'
            END AS status_slot
        FROM jadwal j
        LEFT JOIN kebersihan_inspeksi ki
          ON ki.tanggal = j.tanggal
          AND ki.kode_slot::text = j.kode_slot::text
          AND ki.id_petugas = j.id_petugas
          ${idCabang ? 'AND ki.id_cabang = :id_cabang' : ''}
        LEFT JOIN temuan t
          ON t.id_inspeksi = ki.id_inspeksi
    )`;

    return { cte, replacements };
  }

  // Rekap per petugas. Satu slot bisa punya beberapa inspeksi (beda lokasi), jadi dihitung DISTINCT.
  public async indexPetugasList(data: any) {
    const conn = await rawQuery.getConnection();
    const { cte, replacements } = this.petugasBaseQuery(data);

    const limitOffset = [
      data?.limit != null ? `LIMIT ${Number(data.limit)}` : null,
      data?.offset != null ? `OFFSET ${Number(data.offset)}` : null,
    ]
      .filter(Boolean)
      .join(' ');

    const q = `
    ${cte}
    SELECT
        d.id_petugas,
        d.nama_lengkap,
        COUNT(DISTINCT (d.tanggal, d.kode_slot)) AS total_jadwal,
        COUNT(DISTINCT (d.tanggal, d.kode_slot)) FILTER (WHERE d.status_slot = 'INSPEKSI') AS inspeksi,
        COUNT(DISTINCT (d.tanggal, d.kode_slot)) FILTER (WHERE d.status_slot = 'TIDAK_INSPEKSI') AS tidak_inspeksi,
        COALESCE(SUM(d.jumlah_temuan), 0) AS total_temuan
    FROM detail d
    GROUP BY
        d.id_petugas,
        d.nama_lengkap
    ORDER BY
        d.nama_lengkap,
        d.id_petugas
    ${limitOffset}
    `;

    return conn.query(q, {
      type: QueryTypes.SELECT,
      replacements,
    });
  }

  public async indexPetugas(data: any) {
    const conn = await rawQuery.getConnection();
    const rows = await this.indexPetugasList(data);
    const { cte, replacements } = this.petugasBaseQuery(data);

    const [{ count }] = (await conn.query(
      `${cte} SELECT COUNT(DISTINCT j.id_petugas)::int AS count FROM jadwal j`,
      {
        type: QueryTypes.SELECT,
        replacements,
      }
    )) as any[];

    return { count, rows };
  }

  // Total seluruh petugas untuk progres inspeksi di dashboard.
  public async rekapInspeksi(data: any) {
    const conn = await rawQuery.getConnection();
    const { cte, replacements } = this.petugasBaseQuery(data);

    const q = `
    ${cte}
    SELECT
        COUNT(DISTINCT (d.tanggal, d.kode_slot, d.id_petugas)) AS total_jadwal,
        COUNT(DISTINCT (d.tanggal, d.kode_slot, d.id_petugas)) FILTER (WHERE d.status_slot = 'INSPEKSI') AS inspeksi,
        COUNT(DISTINCT d.id_petugas) AS total_petugas_inspeksi
    FROM detail d
    `;

    const [row]: any = await conn.query(q, {
      type: QueryTypes.SELECT,
      replacements,
    });

    return row;
  }

  // Detail per tanggal & slot satu petugas (untuk kalender laporan petugas).
  // Satu baris per jadwal slot; bila slot diinspeksi di beberapa lokasi, muncul satu baris per inspeksi.
  public async detailPetugas(data: any) {
    const conn = await rawQuery.getConnection();
    const { cte, replacements } = this.petugasBaseQuery(data);

    const q = `
    ${cte}
    SELECT
        TO_CHAR(d.tanggal, 'YYYY-MM-DD') AS tanggal,
        d.kode_slot,
        d.jam_mulai,
        d.jam_selesai,
        d.status_slot,
        d.id_inspeksi,
        d.waktu,
        d.status_kondisi,
        d.catatan_umum,
        l.nama_lokasi,
        d.jumlah_temuan
    FROM detail d
    LEFT JOIN lokasi l
      ON l.id_lokasi = d.id_lokasi
    ORDER BY
        d.tanggal,
        d.jam_mulai NULLS LAST,
        d.kode_slot
    `;

    return conn.query(q, {
      type: QueryTypes.SELECT,
      replacements,
    });
  }
}

export const repository = new Repository();
