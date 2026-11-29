import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { helper } from '../../helpers/helper';
import { repository as repoSantri } from '../app/santri/santri.repository';
import { repository as repoWali } from '../app/orang.tua.wali/orang.tua.wali.repository';
import { repository as repoInstitution } from '../app/institution/institution.repository';
import AppSantri from '../app/santri/santri.model';
import AbsenHarianSantri from '../app/absen.harian.santri/absen.harian.santri.model';
import AbsenKelasSantri from '../app/absen.kelas.santri/absen.kelas.santri.model';
import KebersihanTemuan from '../app/kebersihan.temuan/kebersihan.temuan.model';
import KebersihanInspeksi from '../app/kebersihan.inspeksi/kebersihan.inspeksi.model';
import PerizinanSantri from '../app/perizinan.santri/perizinan.santri.model';
import Pegawai from '../app/pegawai/pegawai.model';
import AbsenHarianPegawai from '../app/pegawai.absen.harian/pegawai.absen.harian.model';
import JurnalKelas from '../app/jurnal.kelas/jurnal.kelas.model';
import { Op, Sequelize, QueryTypes } from 'sequelize';
import moment from 'moment';
import { rawQuery } from '../../helpers/rawQuery';
import { getUserContextData } from '../../context/userContext';
import Lokasi from '../app/location/location.model';
import OrganizationUnit from '../app/organization.unit/organization.unit.model';
import KelasFormal from '../app/kelas.formal/kelas.formal.model';
import KelasMda from '../app/kelas.mda/kelas.mda.model';
import LembagaPendidikanFormal from '../app/lembaga.pendidikan.formal/lembaga.pendidikan.formal.model';
import PenempatanKelasSantri from '../app/penempatan.kelas.santri/penempatan.kelas.santri.model';
import PenempatanKamarSantri from '../app/penempatan.kamar.santri/penempatan.kamar.santri.model';
import LembagaPendidikanKepesantrenan from '../app/lembaga.pendidikan.kepesantrenan/lembaga.pendidikan.kepesantrenan.model';
import Cabang from '../app/cabang/cabang.model';
import AppResource from '../app/resource/resource.model';
import AppResourceRole from '../app/resource.role/resource.role.model';
import JenisGuru from '../app/jenis.guru/jenis.guru.model';
import JadwalPelajaran from '../app/jadwal.pelajaran/jadwal.pelajaran.model';
import JamPelajaran from '../app/jam.pelajaran/jam.pelajaran.model';
import TahunAjaran from '../app/tahun.ajaran/tahun.ajaran.model';
import { TIMEZONE } from '../../utils/constant';
import JamKerjaPegawai from '../app/pegawai.jam.kerja/pegawai.jam.kerja.model';
import * as fs from 'fs';
import * as path from 'path';

const BASE_URL = process.env.SITRENDI_URL || '';
const SECRET_KEY = process.env.SITRENDI_SECRET_KEY || '';

const ONESIGNAL_URL = process.env.ONESIGNAL_URL || '';
const ONESIGNAL_APP_ID = process.env.ONESIGNAL_APP_ID || '';
const ONESIGNAL_APP_KEY = process.env.ONESIGNAL_APP_KEY || '';

interface SyncSantriPayload {
  institution_id: string;
  kelas: string;
  user_id: string;
}

interface NotificationPayload {
  title: string;
  message: string;
  url: string;
  receiver: string[];
}

export default class Service {
  public async syncSantri(data: SyncSantriPayload) {
    if (!BASE_URL) return 'Belum setup url SiTrendi';
    if (!SECRET_KEY) return 'Belum setup secret_key SiTrendi';

    let payload: any = {
      institution_id: data.institution_id,
    };
    if (data.kelas) payload['kelas'] = data.kelas;
    if (data.user_id) payload['user_id'] = data.user_id;

    const timestamp = helper.generateTimestamp();
    const rawBody = JSON.stringify(payload);

    const signature = crypto
      .createHmac('sha256', SECRET_KEY)
      .update(timestamp + rawBody)
      .digest('hex');

    const response = await fetch(`${BASE_URL}/api/open/sync-santri`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Timestamp': timestamp,
        'X-Signature': signature,
      },
      body: rawBody,
    });

    const result = await response.json();
    return result;
  }

  public async syncSantriData(data: any[]) {
    /*
    |--------------------------------------------------------------------------
    | INSTITUTION
    |--------------------------------------------------------------------------
    */
    const institutionMap = new Map();
    for (const item of data) {
      if (!institutionMap.has(item.institution_id)) {
        institutionMap.set(item.institution_id, {
          id_institution: uuidv4(),
          institution_id_sitrendi: item.institution_id,
          institution_name: item.institution_name,
          status: item.is_active ? 1 : 0,
        });
      }
    }
    const institution = Array.from(institutionMap.values());
    await repoInstitution.bulkUpsert(institution);

    const institutionDb = await repoInstitution.list();
    const institutionPkMap = new Map(
      institutionDb.map((item: any) => [
        item.institution_id_sitrendi,
        item.id_institution,
      ])
    );

    /*
    |--------------------------------------------------------------------------
    | LEMBAGA PENDIDIKAN FORMAL
    |--------------------------------------------------------------------------
    */
    const uniqueInstitutions = new Map<string, string>();
    for (const item of data) {
      if (item.institution_id && item.institution_name) {
        uniqueInstitutions.set(
          item.institution_id,
          item.institution_name.trim()
        );
      }
    }

    const lembagaFormalPkMap = new Map<string, string>();
    const lembagaFormalCabangMap = new Map<string, string | null>();

    for (const [
      institution_id,
      institution_name,
    ] of uniqueInstitutions.entries()) {
      const existing = await LembagaPendidikanFormal.findOne({
        where: {
          [Op.or]: [
            { institution_id_sitrendi: institution_id },
            Sequelize.where(
              Sequelize.fn('LOWER', Sequelize.col('nama_lembaga')),
              institution_name.toLowerCase()
            ),
          ],
        },
      });

      if (existing) {
        if (existing.institution_id_sitrendi !== institution_id) {
          await existing.update({ institution_id_sitrendi: institution_id });
        }
        lembagaFormalPkMap.set(institution_id, existing.id_lembaga);
        lembagaFormalCabangMap.set(institution_id, existing.id_cabang || null);
      } else {
        const created = await LembagaPendidikanFormal.create({
          id_lembaga: uuidv4(),
          nama_lembaga: institution_name,
          institution_id_sitrendi: institution_id,
          id_cabang: null,
        });
        lembagaFormalPkMap.set(institution_id, created.id_lembaga);
        lembagaFormalCabangMap.set(institution_id, null);
      }
    }

    /*
    |--------------------------------------------------------------------------
    | WALI
    |--------------------------------------------------------------------------
    */
    const waliMap = new Map();
    for (const item of data) {
      let wali = item.wali;
      if (!waliMap.has(item.user_id) && wali) {
        waliMap.set(item.user_id, {
          id_wali: uuidv4(),
          id_wali_sitrendi: item.user_id,
          nama_wali: wali.nama_wali,
          no_hp: wali.no_hp,
          nik: wali.nik,
          alamat: wali.alamat,
          keterangan: wali.keterangan,
          hubungan: helper.waliData(wali.hubungan, 'hubungan'),
          pendidikan: helper.waliData(wali.pendidikan),
          pekerjaan: helper.waliData(wali.pekerjaan),
        });
      }
    }
    const wali = Array.from(waliMap.values());
    await repoWali.bulkUpsert(wali);

    const waliDb = await repoWali.all({});
    const waliPkMap = new Map(
      waliDb.map((item: any) => [item.id_wali_sitrendi, item.id_wali])
    );

    /*
    |--------------------------------------------------------------------------
    | SANTRI
    |--------------------------------------------------------------------------
    */
    const santriMap = new Map();
    for (const item of data) {
      if (item.is_active !== true) {
        continue;
      }
      const key = `${item.id}_${item.institution_id}`;

      if (!santriMap.has(key)) {
        santriMap.set(key, {
          id_santri: uuidv4(),
          fullname: item.full_name,
          nis: item.nis,
          nik: item.identity_number?.trim() || null,
          gender: item.gender,
          birth_place: item.birth_place,
          birth_date: item.birth_date,
          phone: item.phone,

          id_cabang: lembagaFormalCabangMap.get(item.institution_id) || null,
          nama_cabang: item.nama_cabang || null,

          id_institution: institutionPkMap.get(item.institution_id) || null,
          institution_name: item.institution_name,

          group_code_1: item.group_code_1,
          group_code_2: item.group_code_2,
          group_code_3: item.group_code_3,

          nomor_nasabah: item.nomor_nasabah,
          kartu_santri_nomor: item.kartu_santri_nomor,
          kartu_santri: item.kartu_santri,

          status: item.is_active ? 1 : 0,

          id_santri_sitrendi: item.id,
          institution_id_sitrendi: item.institution_id,
          id_wali_sitrendi: item.user_id,
          id_wali: waliPkMap.get(item.user_id) || null,
          id_lembaga_formal:
            lembagaFormalPkMap.get(item.institution_id) || null,
        });
      }
    }
    const santri = Array.from(santriMap.values());
    await repoSantri.bulkUpsert(santri);

    return {
      institution: institution.length,
      wali: wali.length,
      santri: santri.length,
    };
  }

  public async getSummary(
    tanggal?: string,
    tanggal_mulai?: string,
    tanggal_selesai?: string
  ) {
    const userContext = getUserContextData();
    let dateFilter: any;
    let dateTimeFilter: any;
    let startD: string;
    let endD: string;

    if (tanggal_mulai && tanggal_selesai) {
      dateFilter = { [Op.between]: [tanggal_mulai, tanggal_selesai] };
      dateTimeFilter = {
        [Op.between]: [
          `${tanggal_mulai} 00:00:00`,
          `${tanggal_selesai} 23:59:59`,
        ],
      };
      startD = tanggal_mulai;
      endD = tanggal_selesai;
    } else {
      const targetDate = tanggal || moment().tz(TIMEZONE).format('YYYY-MM-DD');
      dateFilter = targetDate;
      dateTimeFilter = {
        [Op.between]: [`${targetDate} 00:00:00`, `${targetDate} 23:59:59`],
      };
      startD = targetDate;
      endD = targetDate;
    }

    const [
      santriStats,
      absensiStats,
      absensiKelasStats,
      pegawaiStats,
      temuanStats,
      perizinanStats,
      absensiPegawaiStats,
      totalSesiGuru,
      perizinanPegawaiStats,
      inspeksiProgress,
    ] = (await Promise.all([
      AppSantri.findAll({
        attributes: [
          'status',
          [Sequelize.fn('COUNT', Sequelize.col('id_santri')), 'count'],
        ],
        where: userContext?.id_cabang
          ? { id_cabang: userContext.id_cabang }
          : {},
        group: ['status'],
        raw: true,
      }),
      AbsenHarianSantri.findAll({
        attributes: [
          'status_kehadiran',
          [
            Sequelize.fn(
              'COUNT',
              Sequelize.literal('DISTINCT "AbsenHarianSantri".id_santri')
            ),
            'count',
          ],
        ],
        where: {
          tanggal: dateFilter,
          ...(userContext?.id_cabang
            ? { '$santri.id_cabang$': userContext.id_cabang }
            : {}),
        },
        include: userContext?.id_cabang
          ? [
              {
                model: AppSantri,
                as: 'santri',
                attributes: [],
                required: true,
              },
            ]
          : [],
        group: ['status_kehadiran'],
        raw: true,
      }),
      AbsenKelasSantri.findAll({
        attributes: [
          'status_kehadiran',
          [
            Sequelize.fn(
              'COUNT',
              Sequelize.literal('DISTINCT "AbsenKelasSantri".id_santri')
            ),
            'count',
          ],
        ],
        where: {
          tanggal: dateFilter,
          ...(userContext?.id_cabang
            ? { '$santri.id_cabang$': userContext.id_cabang }
            : {}),
        },
        include: userContext?.id_cabang
          ? [
              {
                model: AppSantri,
                as: 'santri',
                attributes: [],
                required: true,
              },
            ]
          : [],
        group: ['status_kehadiran'],
        raw: true,
      }),
      Pegawai.findAll({
        attributes: [
          [
            Sequelize.literal(`
              CASE 
                WHEN id_pegawai IN (SELECT DISTINCT id_guru FROM jenis_guru WHERE id_guru IS NOT NULL) 
                THEN 'GURU' 
                ELSE 'PEGAWAI' END
              `),
            'role',
          ],
          [Sequelize.fn('COUNT', Sequelize.col('id_pegawai')), 'count'],
        ],
        where: {
          status_pegawai: 'Aktif',
          ...(userContext?.id_cabang
            ? { '$organizationUnit.id_cabang$': userContext.id_cabang }
            : {}),
        },
        include: userContext?.id_cabang
          ? [
              {
                model: OrganizationUnit,
                as: 'organizationUnit',
                attributes: [],
                required: true,
              },
            ]
          : [],
        group: [
          Sequelize.literal(`
          CASE 
            WHEN id_pegawai IN (SELECT DISTINCT id_guru FROM jenis_guru WHERE id_guru IS NOT NULL) THEN 'GURU' 
            ELSE 'PEGAWAI' 
          END
        `) as any,
        ],
        raw: true,
      }),
      KebersihanTemuan.findAll({
        include: [
          {
            model: KebersihanInspeksi,
            as: 'kebersihan_inspeksi',
            attributes: [],
            required: true,
            where: userContext?.id_cabang
              ? { id_cabang: userContext.id_cabang }
              : {},
          },
        ],
        attributes: [
          [
            Sequelize.col('kebersihan_inspeksi.status_kondisi'),
            'status_kondisi',
          ],
          [Sequelize.fn('COUNT', Sequelize.col('id_temuan')), 'count'],
        ],
        where: {
          created_at: dateTimeFilter,
          status: { [Op.in]: [0, 1] },
        },
        group: [Sequelize.col('kebersihan_inspeksi.status_kondisi')],
        raw: true,
      }),
      PerizinanSantri.findAll({
        attributes: [
          'status_approval',
          'kondisi',
          [Sequelize.fn('COUNT', Sequelize.col('id_izin')), 'count'],
        ],
        where: {
          created_at: dateTimeFilter,
          is_canceled: false,
          id_santri: { [Op.ne]: null },
          ...(userContext?.id_cabang
            ? { '$santri.id_cabang$': userContext.id_cabang }
            : {}),
        },
        include: userContext?.id_cabang
          ? [
              {
                model: AppSantri,
                as: 'santri',
                attributes: [],
                required: true,
              },
            ]
          : [],
        group: ['status_approval', 'kondisi'],
        raw: true,
      }),
      AbsenHarianPegawai.findAll({
        attributes: [
          'status_kehadiran',
          [
            Sequelize.fn(
              'COUNT',
              Sequelize.literal('DISTINCT "AbsenHarianPegawai"."id_pegawai"')
            ),
            'count',
          ],
        ],
        where: { tanggal: dateFilter },
        include: userContext?.id_cabang
          ? [
              {
                model: Pegawai,
                as: 'pegawai',
                attributes: [],
                required: true,
                include: [
                  {
                    model: OrganizationUnit,
                    as: 'organizationUnit',
                    attributes: [],
                    required: true,
                    where: {
                      id_cabang: userContext.id_cabang,
                    },
                  },
                ],
              },
            ]
          : [],
        group: ['status_kehadiran'],
        raw: true,
      }),
      JurnalKelas.count({
        where: {
          tanggal: dateFilter,
          ...(userContext?.id_lembaga
            ? {
                [Op.or]: [
                  { '$kelasMda.id_lembaga$': userContext.id_lembaga },
                  { '$kelasFormal.id_lembaga$': userContext.id_lembaga },
                ],
              }
            : {}),
        },
        include: userContext?.id_lembaga
          ? [
              {
                model: KelasMda,
                as: 'kelasMda',
                attributes: [],
                required: false,
              },
              {
                model: KelasFormal,
                as: 'kelasFormal',
                attributes: [],
                required: false,
              },
            ]
          : [],
      }),
      PerizinanSantri.findAll({
        attributes: [
          'status_approval',
          'kondisi',
          [Sequelize.fn('COUNT', Sequelize.col('id_izin')), 'count'],
        ],
        where: {
          created_at: dateTimeFilter,
          is_canceled: false,
          id_pegawai: { [Op.ne]: null },
          ...(userContext?.id_cabang
            ? { '$lokasiKerja.id_cabang$': userContext.id_cabang }
            : {}),
        },
        include: userContext?.id_cabang
          ? [
              {
                model: Lokasi,
                as: 'lokasiKerja',
                attributes: [],
                required: true,
              },
            ]
          : [],
        group: ['status_approval', 'kondisi'],
        raw: true,
      }),
      (async () => {
        const conn = await rawQuery.getConnection();
        const todayStr = moment().tz(TIMEZONE).format('YYYY-MM-DD');
        const nowTimeStr = moment().tz(TIMEZONE).format('HH:mm:ss');
        const clampedEnd = endD > todayStr ? todayStr : endD;

        const idCabangFilter = userContext?.id_cabang
          ? 'AND jik.id_cabang = :id_cabang'
          : '';
        const idCabangKiFilter = userContext?.id_cabang
          ? 'AND ki.id_cabang = :id_cabang'
          : '';

        const summaryQuery = `
        WITH tanggal AS (
          SELECT generate_series(
              DATE :startperiod,
              DATE :endperiod,
              INTERVAL '1 day'
          )::date AS tanggal
        ),
        jadwal AS (
            SELECT DISTINCT ON (t.tanggal, jik.kode_slot, jik.id_petugas)
                t.tanggal,
                jik.id_jadwal,
                jik.id_petugas,
                jik.kode_slot,
                msw.jam_mulai,
                msw.jam_selesai
            FROM tanggal t
            JOIN jadwal_inspeksi_kebersihan jik
              ON jik.hari = EXTRACT(ISODOW FROM t.tanggal)
            JOIN pegawai p
              ON p.id_pegawai = jik.id_petugas
            LEFT JOIN master_slot_waktu msw
              ON msw.kode_slot = jik.kode_slot
            WHERE jik.is_active = true
              AND p.deleted_at IS NULL
              ${idCabangFilter}
        )
        SELECT
            COUNT(DISTINCT (j.tanggal, j.kode_slot, j.id_petugas)) AS total_jadwal,
            COUNT(DISTINCT (j.tanggal, j.kode_slot, j.id_petugas)) FILTER (WHERE ki.id_inspeksi IS NOT NULL) AS inspeksi,
            COUNT(DISTINCT j.id_petugas) AS total_petugas_inspeksi
        FROM jadwal j
        LEFT JOIN kebersihan_inspeksi ki
              ON ki.tanggal = j.tanggal
              AND ki.id_petugas = j.id_petugas
              ${idCabangKiFilter}
              AND (
                ki.id_jadwal = j.id_jadwal
                OR ki.kode_slot::text = j.kode_slot::text
                OR (
                  j.jam_mulai IS NOT NULL
                  AND j.jam_selesai IS NOT NULL
                  AND ki.waktu IS NOT NULL
                  AND (
                    (j.jam_mulai <= j.jam_selesai AND ki.waktu BETWEEN j.jam_mulai AND j.jam_selesai)
                    OR (j.jam_mulai > j.jam_selesai AND (ki.waktu >= j.jam_mulai OR ki.waktu <= j.jam_selesai))
                  )
                )
              )
        WHERE (
          j.tanggal < DATE :today
          OR ki.id_inspeksi IS NOT NULL
          OR j.jam_selesai IS NULL
          OR (j.jam_mulai <= j.jam_selesai AND TIME :nowtime >= j.jam_selesai)
        )
        `;

        const [rows]: any = await conn.query(summaryQuery, {
          type: QueryTypes.SELECT,
          replacements: {
            startperiod: startD,
            endperiod: clampedEnd,
            today: todayStr,
            nowtime: nowTimeStr,
            ...(userContext?.id_cabang
              ? { id_cabang: userContext.id_cabang }
              : {}),
          },
        });
        return rows;
      })(),
    ])) as any;

    let activeSantri = 0;
    let totalSantri = 0;
    for (const item of santriStats) {
      const countVal = parseInt(item.count, 10) || 0;
      const statusVal = parseInt(item.status, 10);
      if (statusVal == 1) {
        activeSantri = countVal;
      }
      if (statusVal != 9) {
        totalSantri += countVal;
      }
    }
    const persentaseActive =
      totalSantri > 0
        ? parseFloat(((activeSantri / totalSantri) * 100).toFixed(1))
        : 0;

    let totalHadir = 0;
    let totalIzin = 0;
    let totalSakit = 0;
    let totalAlfa = 0;

    for (const item of absensiStats) {
      const countVal = parseInt(item.count, 10) || 0;
      if (item.status_kehadiran == 'Hadir') totalHadir = countVal;
      else if (item.status_kehadiran == 'Izin') totalIzin = countVal;
      else if (item.status_kehadiran == 'Sakit') totalSakit = countVal;
      else if (item.status_kehadiran == 'Alfa') totalAlfa = countVal;
    }

    const persentaseAbsensi =
      activeSantri > 0
        ? parseFloat(((totalHadir / activeSantri) * 100).toFixed(1))
        : 0;
    const persentaseIzin =
      activeSantri > 0
        ? parseFloat(((totalIzin / activeSantri) * 100).toFixed(1))
        : 0;
    const persentaseSakit =
      activeSantri > 0
        ? parseFloat(((totalSakit / activeSantri) * 100).toFixed(1))
        : 0;
    const persentaseAlfa =
      activeSantri > 0
        ? parseFloat(((totalAlfa / activeSantri) * 100).toFixed(1))
        : 0;

    let totalKelasHadir = 0;
    let totalKelasIzin = 0;
    let totalKelasSakit = 0;
    let totalKelasAlfa = 0;

    for (const item of absensiKelasStats) {
      const countVal = parseInt(item.count, 10) || 0;
      if (item.status_kehadiran == 'Hadir') totalKelasHadir = countVal;
      else if (item.status_kehadiran == 'Izin') totalKelasIzin = countVal;
      else if (item.status_kehadiran == 'Sakit') totalKelasSakit = countVal;
      else if (item.status_kehadiran == 'Alfa') totalKelasAlfa = countVal;
    }

    const persentaseKelasAbsensi =
      activeSantri > 0
        ? parseFloat(((totalKelasHadir / activeSantri) * 100).toFixed(1))
        : 0;
    const persentaseKelasIzin =
      activeSantri > 0
        ? parseFloat(((totalKelasIzin / activeSantri) * 100).toFixed(1))
        : 0;
    const persentaseKelasSakit =
      activeSantri > 0
        ? parseFloat(((totalKelasSakit / activeSantri) * 100).toFixed(1))
        : 0;
    const persentaseKelasAlfa =
      activeSantri > 0
        ? parseFloat(((totalKelasAlfa / activeSantri) * 100).toFixed(1))
        : 0;

    let totalGuruAktif = 0;
    let totalPegawaiAktif = 0;
    for (const item of pegawaiStats) {
      const countVal = parseInt(item.count, 10) || 0;
      if (item.role === 'GURU') totalGuruAktif = countVal;
      else if (item.role === 'PEGAWAI') totalPegawaiAktif = countVal;
    }

    let total_temuan = 0;
    let temuan_kotor = 0;
    let temuan_rusak = 0;
    for (const item of temuanStats) {
      const countVal = parseInt(item.count, 10) || 0;
      total_temuan += countVal;
      const statusKondisi =
        item.status_kondisi || item['kebersihan_inspeksi.status_kondisi'];
      if (statusKondisi === 'KOTOR') temuan_kotor = countVal;
      else if (statusKondisi === 'RUSAK') temuan_rusak = countVal;
    }

    let total_perizinan = 0;
    let perizinan_menunggu = 0;
    let perizinan_disetujui = 0;
    let perizinan_overdue = 0;

    for (const item of perizinanStats) {
      const countVal = parseInt(item.count, 10) || 0;
      const status = item.status_approval;
      const kondisi = item.kondisi;

      if (
        ['Rumah', 'Kembali', 'Menunggu', 'Disetujui'].includes(status) &&
        (!kondisi || !['Closed', 'Arsip'].includes(kondisi))
      ) {
        total_perizinan += countVal;
      }

      if (
        status === 'Menunggu' &&
        (!kondisi || !['Closed', 'Arsip'].includes(kondisi))
      ) {
        perizinan_menunggu += countVal;
      }

      if (
        status === 'Disetujui' &&
        (!kondisi || !['Closed', 'Arsip'].includes(kondisi))
      ) {
        perizinan_disetujui += countVal;
      }

      if (kondisi === 'Overdue') {
        perizinan_overdue += countVal;
      }
    }

    let totalPegawaiHadir = 0;
    let totalPegawaiIzin = 0;
    let totalPegawaiSakit = 0;
    let totalPegawaiAlfa = 0;

    for (const item of absensiPegawaiStats) {
      const countVal = parseInt(item.count, 10) || 0;
      if (item.status_kehadiran == 'Hadir') totalPegawaiHadir = countVal;
      else if (item.status_kehadiran == 'Izin') totalPegawaiIzin = countVal;
      else if (item.status_kehadiran == 'Sakit') totalPegawaiSakit = countVal;
      else if (item.status_kehadiran == 'Alfa') totalPegawaiAlfa = countVal;
    }

    const totalPegawaiAktifSum = totalGuruAktif + totalPegawaiAktif;

    const persentasePegawaiAbsensi =
      totalPegawaiAktifSum > 0
        ? parseFloat(
            ((totalPegawaiHadir / totalPegawaiAktifSum) * 100).toFixed(1)
          )
        : 0;
    const persentasePegawaiIzin =
      totalPegawaiAktifSum > 0
        ? parseFloat(
            ((totalPegawaiIzin / totalPegawaiAktifSum) * 100).toFixed(1)
          )
        : 0;
    const persentasePegawaiSakit =
      totalPegawaiAktifSum > 0
        ? parseFloat(
            ((totalPegawaiSakit / totalPegawaiAktifSum) * 100).toFixed(1)
          )
        : 0;
    const persentasePegawaiAlfa =
      totalPegawaiAktifSum > 0
        ? parseFloat(
            ((totalPegawaiAlfa / totalPegawaiAktifSum) * 100).toFixed(1)
          )
        : 0;

    const totalPetugasInspeksi =
      parseInt(String(inspeksiProgress?.total_petugas_inspeksi), 10) || 0;

    let total_perizinan_pegawai = 0;
    let perizinan_pegawai_menunggu = 0;
    let perizinan_pegawai_disetujui = 0;
    let perizinan_pegawai_overdue = 0;

    for (const item of perizinanPegawaiStats) {
      const countVal = parseInt(item.count, 10) || 0;
      const status = item.status_approval;
      const kondisi = item.kondisi;

      if (
        ['Menunggu', 'Disetujui'].includes(status) &&
        (!kondisi || !['Closed', 'Arsip'].includes(kondisi))
      ) {
        total_perizinan_pegawai += countVal;
      }

      if (
        status === 'Menunggu' &&
        (!kondisi || !['Closed', 'Arsip'].includes(kondisi))
      ) {
        perizinan_pegawai_menunggu += countVal;
      }

      if (
        status === 'Disetujui' &&
        (!kondisi || !['Closed', 'Arsip'].includes(kondisi))
      ) {
        perizinan_pegawai_disetujui += countVal;
      }

      if (kondisi === 'Overdue') {
        perizinan_pegawai_overdue += countVal;
      }
    }

    return {
      total_santri: {
        aktif: activeSantri,
        keseluruhan: totalSantri,
        persentase: persentaseActive,
      },
      total_guru_aktif: totalGuruAktif,
      total_pegawai_aktif: totalPegawaiAktif,
      total_absensi: {
        hadir: totalHadir,
        persentase: persentaseAbsensi,
        izin: totalIzin,
        persentase_izin: persentaseIzin,
        sakit: totalSakit,
        persentase_sakit: persentaseSakit,
        alfa: totalAlfa,
        persentase_alfa: persentaseAlfa,
      },
      total_absensi_kelas: {
        hadir: totalKelasHadir,
        persentase: persentaseKelasAbsensi,
        izin: totalKelasIzin,
        persentase_izin: persentaseKelasIzin,
        sakit: totalKelasSakit,
        persentase_sakit: persentaseKelasSakit,
        alfa: totalKelasAlfa,
        persentase_alfa: persentaseKelasAlfa,
      },
      total_temuan,
      temuan_kotor,
      temuan_rusak,
      total_perizinan,
      perizinan_menunggu,
      perizinan_disetujui,
      perizinan_overdue,
      total_absensi_pegawai: {
        hadir: totalPegawaiHadir,
        persentase: persentasePegawaiAbsensi,
        izin: totalPegawaiIzin,
        persentase_izin: persentasePegawaiIzin,
        sakit: totalPegawaiSakit,
        persentase_sakit: persentasePegawaiSakit,
        alfa: totalPegawaiAlfa,
        persentase_alfa: persentasePegawaiAlfa,
      },
      total_sesi_guru: totalSesiGuru,
      total_petugas_inspeksi: totalPetugasInspeksi,
      petugas_inspeksi_progress: {
        target: parseInt(inspeksiProgress?.total_jadwal, 10) || 0,
        actual: parseInt(inspeksiProgress?.inspeksi, 10) || 0,
      },
      total_perizinan_pegawai: {
        total: total_perizinan_pegawai,
        menunggu: perizinan_pegawai_menunggu,
        disetujui: perizinan_pegawai_disetujui,
        overdue: perizinan_pegawai_overdue,
      },
    };
  }

  public async sendNotification(data: NotificationPayload) {
    if (!ONESIGNAL_URL) return 'Belum setup url OneSignal';
    if (!ONESIGNAL_APP_ID) return 'Belum setup app_id OneSignal';
    if (!ONESIGNAL_APP_KEY) return 'Belum setup app_key OneSignal';

    const response = await fetch(`${ONESIGNAL_URL}/notifications`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Key ${ONESIGNAL_APP_KEY}`,
      },
      body: JSON.stringify({
        app_id: ONESIGNAL_APP_ID,
        headings: {
          en: data.title,
        },
        contents: {
          en: data.message,
        },
        target_channel: 'push',
        include_aliases: {
          external_id: data.receiver,
        },
        url: data.url,
      }),
    });

    const result = await response.json();

    return result;
  }

  public async mapSantriRelations() {
    const santris = await AppSantri.findAll({
      where: {
        status: { [Op.ne]: 9 },
      },
    });

    let mappedCount = 0;

    for (const santri of santris) {
      const activeClass = await PenempatanKelasSantri.findOne({
        where: { id_santri: santri.id_santri, status: 'Aktif' },
        include: [
          {
            model: KelasFormal,
            as: 'kelasFormal',
            include: [
              {
                model: LembagaPendidikanFormal,
                as: 'lembaga',
                include: [
                  {
                    model: Cabang,
                    as: 'cabang',
                  },
                ],
              },
            ],
          },
          {
            model: KelasMda,
            as: 'kelasMda',
            include: [
              {
                model: LembagaPendidikanKepesantrenan,
                as: 'lembaga',
                include: [
                  {
                    model: Cabang,
                    as: 'cabang',
                  },
                ],
              },
            ],
          },
        ],
      });

      const activeRoom = await PenempatanKamarSantri.findOne({
        where: { id_santri: santri.id_santri, status: 'Aktif' },
        include: [
          {
            model: Lokasi,
            as: 'lokasi',
            include: [
              {
                model: Cabang,
                as: 'cabang',
              },
            ],
          },
        ],
      });

      if (activeClass || activeRoom) {
        let id_kelas_formal = activeClass?.id_kelas_formal || null;
        let id_kelas_mda = activeClass?.id_kelas_mda || null;
        let id_lembaga_formal = activeClass?.kelasFormal?.id_lembaga || null;
        let id_lembaga_mda = activeClass?.kelasMda?.id_lembaga || null;

        let id_cabang: string | null = null;
        let nama_cabang: string | null = null;

        if (activeClass?.kelasFormal?.lembaga?.id_cabang) {
          id_cabang = activeClass.kelasFormal.lembaga.id_cabang;
          nama_cabang =
            activeClass.kelasFormal.lembaga.cabang?.nama_cabang || null;
        } else if (activeClass?.kelasMda?.lembaga?.id_cabang) {
          id_cabang = activeClass.kelasMda.lembaga.id_cabang;
          nama_cabang =
            activeClass.kelasMda.lembaga.cabang?.nama_cabang || null;
        } else if (activeRoom?.lokasi?.id_cabang) {
          id_cabang = activeRoom.lokasi.id_cabang;
          nama_cabang = activeRoom.lokasi.cabang?.nama_cabang || null;
        }

        await santri.update({
          id_cabang,
          nama_cabang,
          id_lembaga_formal,
          id_lembaga_mda,
          id_kelas_formal,
          id_kelas_mda,
          updated_at: helper.date(),
        });

        mappedCount++;
      }
    }

    return {
      total_santri_processed: santris.length,
      mapped_count: mappedCount,
    };
  }

  public async getSummaryKepesantrenan(
    tanggal?: string,
    tanggal_mulai?: string,
    tanggal_selesai?: string,
    id_cabang?: string,
    id_lokasi?: string
  ) {
    let dateFilter: any;
    let dateTimeFilter: any;
    let startD: string;
    let endD: string;

    if (tanggal_mulai && tanggal_selesai) {
      dateFilter = { [Op.between]: [tanggal_mulai, tanggal_selesai] };
      dateTimeFilter = {
        [Op.between]: [
          `${tanggal_mulai} 00:00:00`,
          `${tanggal_selesai} 23:59:59`,
        ],
      };
      startD = tanggal_mulai;
      endD = tanggal_selesai;
    } else {
      const targetDate = tanggal || moment().tz(TIMEZONE).format('YYYY-MM-DD');
      dateFilter = targetDate;
      dateTimeFilter = {
        [Op.between]: [`${targetDate} 00:00:00`, `${targetDate} 23:59:59`],
      };
      startD = targetDate;
      endD = targetDate;
    }

    const [
      santriStats,
      absensiStats,
      perizinanStats,
      pegawaiStats,
      absensiPegawaiStats,
      perizinanPegawaiStats,
      inspeksiStats,
      temuanStats,
      temuanProgress,
    ] = (await Promise.all([
      AppSantri.findAll({
        attributes: [
          'status',
          [Sequelize.fn('COUNT', Sequelize.col('id_santri')), 'count'],
        ],
        where: {
          id_cabang: id_cabang,
        },
        group: ['status'],
        raw: true,
      }),
      AbsenHarianSantri.findAll({
        attributes: [
          'status_kehadiran',
          [
            Sequelize.fn(
              'COUNT',
              Sequelize.literal('DISTINCT "AbsenHarianSantri".id_santri')
            ),
            'count',
          ],
        ],
        where: {
          tanggal: dateFilter,
          ...{ '$santri.id_cabang$': id_cabang },
          ...(id_lokasi ? { id_lokasi_kamar: id_lokasi } : {}),
        },
        include: [
          {
            model: AppSantri,
            as: 'santri',
            attributes: [],
            required: true,
          },
        ],
        group: ['status_kehadiran'],
        raw: true,
      }),
      PerizinanSantri.findAll({
        attributes: [
          'status_approval',
          'kondisi',
          [Sequelize.fn('COUNT', Sequelize.col('id_izin')), 'count'],
        ],
        where: {
          created_at: dateTimeFilter,
          is_canceled: false,
          id_santri: { [Op.ne]: null },
          ...{ '$santri.id_cabang$': id_cabang },
          ...(id_lokasi ? { id_lokasi_kamar: id_lokasi } : {}),
        },
        include: [
          {
            model: AppSantri,
            as: 'santri',
            attributes: [],
            required: true,
          },
        ],
        group: ['status_approval', 'kondisi'],
        raw: true,
      }),
      (async () => {
        const conn = await rawQuery.getConnection();

        const summaryQuery = `SELECT CASE WHEN id_pegawai IN (SELECT DISTINCT id_guru FROM jenis_guru WHERE id_guru IS NOT NULL) THEN 'GURU' ELSE 'PEGAWAI' END AS role, COUNT(id_pegawai) AS count 
        FROM pegawai LEFT JOIN orgunit o ON pegawai.id_orgunit = o.id_orgunit WHERE status_pegawai = 'Aktif' AND pegawai.deleted_at IS NULL AND o.id_cabang = :id_cabang
        GROUP BY role`;

        const rows: any = await conn.query(summaryQuery, {
          type: QueryTypes.SELECT,
          replacements: {
            id_cabang: id_cabang,
          },
        });
        return rows;
      })(),
      AbsenHarianPegawai.findAll({
        attributes: [
          'status_kehadiran',
          [
            Sequelize.fn(
              'COUNT',
              Sequelize.literal('DISTINCT "AbsenHarianPegawai"."id_pegawai"')
            ),
            'count',
          ],
        ],
        where: { tanggal: dateFilter },
        include: [
          {
            model: Pegawai,
            as: 'pegawai',
            attributes: [],
            required: true,
            include: [
              {
                model: OrganizationUnit,
                as: 'organizationUnit',
                attributes: [],
                required: true,
                where: {
                  id_cabang: id_cabang,
                },
              },
            ],
          },
        ],
        group: ['status_kehadiran'],
        raw: true,
      }),
      PerizinanSantri.findAll({
        attributes: [
          'status_approval',
          'kondisi',
          [Sequelize.fn('COUNT', Sequelize.col('id_izin')), 'count'],
        ],
        where: {
          created_at: dateTimeFilter,
          is_canceled: false,
          id_pegawai: { [Op.ne]: null },
          ...{ '$lokasiKerja.id_cabang$': id_cabang },
        },
        include: [
          {
            model: Lokasi,
            as: 'lokasiKerja',
            attributes: [],
            required: true,
          },
        ],
        group: ['status_approval', 'kondisi'],
        raw: true,
      }),
      KebersihanInspeksi.findAll({
        include: [
          {
            model: Lokasi,
            as: 'lokasi',
            attributes: [],
            required: true,
            where: {
              jenis_lokasi: {
                [Op.in]: ['Asrama', 'Kamar'],
              },
            },
          },
        ],
        attributes: [
          [Sequelize.fn('COUNT', Sequelize.col('id_inspeksi')), 'count'],
        ],
        where: { created_at: dateTimeFilter, id_cabang: id_cabang },
        raw: true,
      }),
      KebersihanTemuan.findAll({
        include: [
          {
            model: KebersihanInspeksi,
            as: 'kebersihan_inspeksi',
            attributes: [],
            required: true,
            where: {
              id_cabang: id_cabang,
            },
            include: [
              {
                model: Lokasi,
                as: 'lokasi',
                attributes: [],
                required: true,
                where: {
                  jenis_lokasi: {
                    [Op.in]: ['Asrama', 'Kamar'],
                  },
                },
              },
            ],
          },
        ],
        attributes: [
          [
            Sequelize.col('kebersihan_inspeksi.status_kondisi'),
            'status_kondisi',
          ],
          [Sequelize.fn('COUNT', Sequelize.col('id_temuan')), 'count'],
        ],
        where: {
          created_at: dateTimeFilter,
          status: { [Op.in]: [0, 1] },
        },
        group: [Sequelize.col('kebersihan_inspeksi.status_kondisi')],
        raw: true,
      }),
      KebersihanTemuan.findAll({
        include: [
          {
            model: KebersihanInspeksi,
            as: 'kebersihan_inspeksi',
            attributes: [],
            required: true,
            where: {
              id_cabang: id_cabang,
            },
            include: [
              {
                model: Lokasi,
                as: 'lokasi',
                attributes: [],
                required: true,
                where: {
                  jenis_lokasi: {
                    [Op.in]: ['Asrama', 'Kamar'],
                  },
                },
              },
            ],
          },
        ],
        attributes: [
          'status',
          [Sequelize.fn('COUNT', Sequelize.col('id_temuan')), 'count'],
        ],
        where: {
          created_at: dateTimeFilter,
        },
        group: ['status'],
        raw: true,
      }),
    ])) as any;

    let activeSantri = 0;
    let totalSantri = 0;
    for (const item of santriStats) {
      const countVal = parseInt(item.count, 10) || 0;
      const statusVal = parseInt(item.status, 10);
      if (statusVal == 1) {
        activeSantri = countVal;
      }
      if (statusVal != 9) {
        totalSantri += countVal;
      }
    }
    const persentaseActive =
      totalSantri > 0
        ? parseFloat(((activeSantri / totalSantri) * 100).toFixed(1))
        : 0;

    let totalHadir = 0;
    let totalIzin = 0;
    let totalSakit = 0;
    let totalAlfa = 0;

    for (const item of absensiStats) {
      const countVal = parseInt(item.count, 10) || 0;
      if (item.status_kehadiran == 'Hadir') totalHadir = countVal;
      else if (item.status_kehadiran == 'Izin') totalIzin = countVal;
      else if (item.status_kehadiran == 'Sakit') totalSakit = countVal;
      else if (item.status_kehadiran == 'Alfa') totalAlfa = countVal;
    }

    const persentaseAbsensi =
      activeSantri > 0
        ? parseFloat(((totalHadir / activeSantri) * 100).toFixed(1))
        : 0;
    const persentaseIzin =
      activeSantri > 0
        ? parseFloat(((totalIzin / activeSantri) * 100).toFixed(1))
        : 0;
    const persentaseSakit =
      activeSantri > 0
        ? parseFloat(((totalSakit / activeSantri) * 100).toFixed(1))
        : 0;
    const persentaseAlfa =
      activeSantri > 0
        ? parseFloat(((totalAlfa / activeSantri) * 100).toFixed(1))
        : 0;

    let total_perizinan = 0;
    let perizinan_menunggu = 0;
    let perizinan_disetujui = 0;
    let perizinan_overdue = 0;

    for (const item of perizinanStats) {
      const countVal = parseInt(item.count, 10) || 0;
      const status = item.status_approval;
      const kondisi = item.kondisi;

      if (
        ['Rumah', 'Kembali', 'Menunggu', 'Disetujui'].includes(status) &&
        (!kondisi || !['Closed', 'Arsip'].includes(kondisi))
      ) {
        total_perizinan += countVal;
      }

      if (
        status === 'Menunggu' &&
        (!kondisi || !['Closed', 'Arsip'].includes(kondisi))
      ) {
        perizinan_menunggu += countVal;
      }

      if (
        status === 'Disetujui' &&
        (!kondisi || !['Closed', 'Arsip'].includes(kondisi))
      ) {
        perizinan_disetujui += countVal;
      }

      if (kondisi === 'Overdue') {
        perizinan_overdue += countVal;
      }
    }

    let totalGuruAktif = 0;
    let totalPegawaiAktif = 0;
    for (const item of pegawaiStats) {
      const countVal = parseInt(item.count, 10) || 0;
      if (item.role === 'GURU') totalGuruAktif = countVal;
      else if (item.role === 'PEGAWAI') totalPegawaiAktif = countVal;
    }

    let totalPegawaiHadir = 0;
    let totalPegawaiIzin = 0;
    let totalPegawaiSakit = 0;
    let totalPegawaiAlfa = 0;

    for (const item of absensiPegawaiStats) {
      const countVal = parseInt(item.count, 10) || 0;
      if (item.status_kehadiran == 'Hadir') totalPegawaiHadir = countVal;
      else if (item.status_kehadiran == 'Izin') totalPegawaiIzin = countVal;
      else if (item.status_kehadiran == 'Sakit') totalPegawaiSakit = countVal;
      else if (item.status_kehadiran == 'Alfa') totalPegawaiAlfa = countVal;
    }

    const totalPegawaiAktifSum = totalGuruAktif + totalPegawaiAktif;

    const persentasePegawaiAbsensi =
      totalPegawaiAktifSum > 0
        ? parseFloat(
            ((totalPegawaiHadir / totalPegawaiAktifSum) * 100).toFixed(1)
          )
        : 0;
    const persentasePegawaiIzin =
      totalPegawaiAktifSum > 0
        ? parseFloat(
            ((totalPegawaiIzin / totalPegawaiAktifSum) * 100).toFixed(1)
          )
        : 0;
    const persentasePegawaiSakit =
      totalPegawaiAktifSum > 0
        ? parseFloat(
            ((totalPegawaiSakit / totalPegawaiAktifSum) * 100).toFixed(1)
          )
        : 0;
    const persentasePegawaiAlfa =
      totalPegawaiAktifSum > 0
        ? parseFloat(
            ((totalPegawaiAlfa / totalPegawaiAktifSum) * 100).toFixed(1)
          )
        : 0;

    let total_perizinan_pegawai = 0;
    let perizinan_pegawai_menunggu = 0;
    let perizinan_pegawai_disetujui = 0;
    let perizinan_pegawai_overdue = 0;

    for (const item of perizinanPegawaiStats) {
      const countVal = parseInt(item.count, 10) || 0;
      const status = item.status_approval;
      const kondisi = item.kondisi;

      if (
        ['Menunggu', 'Disetujui'].includes(status) &&
        (!kondisi || !['Closed', 'Arsip'].includes(kondisi))
      ) {
        total_perizinan_pegawai += countVal;
      }

      if (
        status === 'Menunggu' &&
        (!kondisi || !['Closed', 'Arsip'].includes(kondisi))
      ) {
        perizinan_pegawai_menunggu += countVal;
      }

      if (
        status === 'Disetujui' &&
        (!kondisi || !['Closed', 'Arsip'].includes(kondisi))
      ) {
        perizinan_pegawai_disetujui += countVal;
      }

      if (kondisi === 'Overdue') {
        perizinan_pegawai_overdue += countVal;
      }
    }

    let total_inspeksi = 0;
    for (const item of inspeksiStats) {
      const countVal = parseInt(item.count, 10) || 0;
      total_inspeksi += countVal;
    }

    let total_temuan = 0;
    let temuan_kotor = 0;
    let temuan_rusak = 0;
    for (const item of temuanStats) {
      const countVal = parseInt(item.count, 10) || 0;
      total_temuan += countVal;
      const statusKondisi =
        item.status_kondisi || item['kebersihan_inspeksi.status_kondisi'];
      if (statusKondisi === 'KOTOR') temuan_kotor = countVal;
      else if (statusKondisi === 'RUSAK') temuan_rusak = countVal;
    }

    let total_belum_diproses = 0;
    let total_sedang_diproses = 0;
    let total_sudah_diproses = 0;
    let total_tidak_dapat_diproses = 0;

    for (const item of temuanProgress) {
      const status = item.status;
      if (status === 0) total_belum_diproses += 1;
      else if (status === 1) total_sedang_diproses += 1;
      else if (status === 2) total_sudah_diproses += 1;
      else if (status === 3) total_tidak_dapat_diproses += 1;
    }

    return {
      total_santri: {
        aktif: activeSantri,
        keseluruhan: totalSantri,
        persentase: persentaseActive,
      },
      total_guru_aktif: totalGuruAktif,
      total_pegawai_aktif: totalPegawaiAktif,
      total_pegawai_aktif_sum: totalPegawaiAktifSum,
      total_absensi: {
        hadir: totalHadir,
        persentase: persentaseAbsensi,
        izin: totalIzin,
        persentase_izin: persentaseIzin,
        sakit: totalSakit,
        persentase_sakit: persentaseSakit,
        alfa: totalAlfa,
        persentase_alfa: persentaseAlfa,
      },
      perizinan_menunggu,
      perizinan_disetujui,
      perizinan_overdue,
      total_absensi_pegawai: {
        hadir: totalPegawaiHadir,
        persentase: persentasePegawaiAbsensi,
        izin: totalPegawaiIzin,
        persentase_izin: persentasePegawaiIzin,
        sakit: totalPegawaiSakit,
        persentase_sakit: persentasePegawaiSakit,
        alfa: totalPegawaiAlfa,
        persentase_alfa: persentasePegawaiAlfa,
      },
      total_perizinan_pegawai: {
        total: total_perizinan_pegawai,
        menunggu: perizinan_pegawai_menunggu,
        disetujui: perizinan_pegawai_disetujui,
        overdue: perizinan_pegawai_overdue,
      },
      total_inspeksi,
      total_temuan,
      temuan_kotor,
      temuan_rusak,
      total_belum_diproses,
      total_sedang_diproses,
      total_sudah_diproses,
      total_tidak_dapat_diproses,
    };
  }

  public async getSummaryLembagaFormal(
    tanggal?: string,
    tanggal_mulai?: string,
    tanggal_selesai?: string,
    id_cabang?: string,
    id_lokasi?: string,
    id_lembaga?: string
  ) {
    let dateFilter: any;
    let dateTimeFilter: any;
    let startD: string;
    let endD: string;

    if (tanggal_mulai && tanggal_selesai) {
      dateFilter = { [Op.between]: [tanggal_mulai, tanggal_selesai] };
      dateTimeFilter = {
        [Op.between]: [
          `${tanggal_mulai} 00:00:00`,
          `${tanggal_selesai} 23:59:59`,
        ],
      };
      startD = tanggal_mulai;
      endD = tanggal_selesai;
    } else {
      const targetDate = tanggal || moment().tz(TIMEZONE).format('YYYY-MM-DD');
      dateFilter = targetDate;
      dateTimeFilter = {
        [Op.between]: [`${targetDate} 00:00:00`, `${targetDate} 23:59:59`],
      };
      startD = targetDate;
      endD = targetDate;
    }

    const [santriStats, absensiKelasStats, pegawaiStats, absensiPegawaiStats] =
      (await Promise.all([
        (async () => {
          const conn = await rawQuery.getConnection();

          const summaryQuery = `SELECT status, 
        COUNT(id_santri) AS count
        FROM santri WHERE id_cabang = :id_cabang AND id_kelas_formal IS NOT NULL GROUP BY status`;

          const rows: any = await conn.query(summaryQuery, {
            type: QueryTypes.SELECT,
            replacements: {
              id_cabang: id_cabang,
            },
          });
          return rows;
        })(),
        (async () => {
          const conn = await rawQuery.getConnection();

          const summaryQuery = `
        SELECT 
            aks.status_kehadiran, 
            COUNT(DISTINCT aks.id_santri) AS count
        FROM absen_kelas_santri aks 
        INNER JOIN santri s ON aks.id_santri = s.id_santri 
        WHERE s.id_cabang = :id_cabang AND s.id_kelas_formal IS NOT NULL 
          AND aks.tanggal BETWEEN :startperiod AND :endperiod
        GROUP BY aks.status_kehadiran`;

          const rows: any = await conn.query(summaryQuery, {
            type: QueryTypes.SELECT,
            replacements: {
              startperiod: startD,
              endperiod: endD,
              id_cabang: id_cabang,
            },
          });
          return rows;
        })(),
        (async () => {
          const conn = await rawQuery.getConnection();

          const summaryQuery = `SELECT o.lembaga_type, CASE WHEN id_pegawai IN (SELECT DISTINCT id_guru FROM jenis_guru WHERE id_guru IS NOT NULL) THEN 'GURU' ELSE 'PEGAWAI' END AS role, COUNT(id_pegawai) AS count 
        FROM pegawai LEFT JOIN orgunit o ON pegawai.id_orgunit = o.id_orgunit WHERE status_pegawai = 'Aktif' AND pegawai.deleted_at IS NULL AND o.id_cabang = :id_cabang
        GROUP BY role, o.lembaga_type`;

          const rows: any = await conn.query(summaryQuery, {
            type: QueryTypes.SELECT,
            replacements: {
              id_cabang: id_cabang,
            },
          });
          return rows;
        })(),
        AbsenHarianPegawai.findAll({
          attributes: [
            'status_kehadiran',
            [
              Sequelize.fn(
                'COUNT',
                Sequelize.literal('DISTINCT "AbsenHarianPegawai"."id_pegawai"')
              ),
              'count',
            ],
          ],
          where: {
            tanggal: dateFilter,
          },
          include: [
            {
              model: Pegawai,
              as: 'pegawai',
              attributes: [],
              required: true,
              include: [
                {
                  model: OrganizationUnit,
                  as: 'organizationUnit',
                  attributes: [],
                  required: true,
                  where: {
                    id_cabang: id_cabang,
                    lembaga_type: 'FORMAL',
                  },
                },
              ],
            },
          ],
          group: ['status_kehadiran'],
          raw: true,
        }),
      ])) as any;

    let activeSantri = 0;
    let totalSantri = 0;
    for (const item of santriStats) {
      const countVal = parseInt(item.count, 10) || 0;
      const statusVal = parseInt(item.status, 10);
      if (statusVal == 1) {
        activeSantri = countVal;
      }
      if (statusVal != 9) {
        totalSantri += countVal;
      }
    }

    const persentaseActive =
      totalSantri > 0
        ? parseFloat(((activeSantri / totalSantri) * 100).toFixed(1))
        : 0;

    let totalKelasHadir = 0;
    let totalKelasIzin = 0;
    let totalKelasSakit = 0;
    let totalKelasAlfa = 0;

    for (const item of absensiKelasStats) {
      const countVal = parseInt(item.count, 10) || 0;
      if (item.status_kehadiran == 'Hadir') totalKelasHadir = countVal;
      else if (item.status_kehadiran == 'Izin') totalKelasIzin = countVal;
      else if (item.status_kehadiran == 'Sakit') totalKelasSakit = countVal;
      else if (item.status_kehadiran == 'Alfa') totalKelasAlfa = countVal;
    }

    let totalGuruFormalAktif = 0;

    for (const item of pegawaiStats) {
      const countVal = parseInt(item.count, 10) || 0;
      if (item.lembaga_type === 'FORMAL') {
        if (item.role === 'GURU') {
          totalGuruFormalAktif += countVal;
        }
      }
    }

    const totalPegawaiAktifSum = totalGuruFormalAktif;

    const persentaseKelasAbsensi =
      activeSantri > 0
        ? parseFloat(((totalKelasHadir / activeSantri) * 100).toFixed(1))
        : 0;
    const persentaseKelasIzin =
      activeSantri > 0
        ? parseFloat(((totalKelasIzin / activeSantri) * 100).toFixed(1))
        : 0;
    const persentaseKelasSakit =
      activeSantri > 0
        ? parseFloat(((totalKelasSakit / activeSantri) * 100).toFixed(1))
        : 0;
    const persentaseKelasAlfa =
      activeSantri > 0
        ? parseFloat(((totalKelasAlfa / activeSantri) * 100).toFixed(1))
        : 0;

    let totalPegawaiHadir = 0;
    let totalPegawaiIzin = 0;
    let totalPegawaiSakit = 0;
    let totalPegawaiAlfa = 0;

    for (const item of absensiPegawaiStats) {
      const countVal = parseInt(item.count, 10) || 0;
      if (item.status_kehadiran == 'Hadir') totalPegawaiHadir = countVal;
      else if (item.status_kehadiran == 'Izin') totalPegawaiIzin = countVal;
      else if (item.status_kehadiran == 'Sakit') totalPegawaiSakit = countVal;
      else if (item.status_kehadiran == 'Alfa') totalPegawaiAlfa = countVal;
    }

    const persentasePegawaiAbsensi =
      totalPegawaiAktifSum > 0
        ? parseFloat(
            ((totalPegawaiHadir / totalPegawaiAktifSum) * 100).toFixed(1)
          )
        : 0;
    const persentasePegawaiIzin =
      totalPegawaiAktifSum > 0
        ? parseFloat(
            ((totalPegawaiIzin / totalPegawaiAktifSum) * 100).toFixed(1)
          )
        : 0;
    const persentasePegawaiSakit =
      totalPegawaiAktifSum > 0
        ? parseFloat(
            ((totalPegawaiSakit / totalPegawaiAktifSum) * 100).toFixed(1)
          )
        : 0;
    const persentasePegawaiAlfa =
      totalPegawaiAktifSum > 0
        ? parseFloat(
            ((totalPegawaiAlfa / totalPegawaiAktifSum) * 100).toFixed(1)
          )
        : 0;

    return {
      total_santri: {
        aktif: activeSantri,
        keseluruhan: totalSantri,
        persentase: persentaseActive,
      },
      total_guru_aktif: totalPegawaiAktifSum,
      total_absensi_kelas: {
        hadir: totalKelasHadir,
        persentase: persentaseKelasAbsensi,
        izin: totalKelasIzin,
        persentase_izin: persentaseKelasIzin,
        sakit: totalKelasSakit,
        persentase_sakit: persentaseKelasSakit,
        alfa: totalKelasAlfa,
        persentase_alfa: persentaseKelasAlfa,
      },
      total_absensi_pegawai: {
        hadir: totalPegawaiHadir,
        persentase: persentasePegawaiAbsensi,
        izin: totalPegawaiIzin,
        persentase_izin: persentasePegawaiIzin,
        sakit: totalPegawaiSakit,
        persentase_sakit: persentasePegawaiSakit,
        alfa: totalPegawaiAlfa,
        persentase_alfa: persentasePegawaiAlfa,
      },
    };
  }

  public async getSummaryLembagaNonFormal(
    tanggal?: string,
    tanggal_mulai?: string,
    tanggal_selesai?: string,
    id_cabang?: string,
    id_lokasi?: string,
    id_lembaga?: string
  ) {
    let dateFilter: any;
    let dateTimeFilter: any;
    let startD: string;
    let endD: string;

    if (tanggal_mulai && tanggal_selesai) {
      dateFilter = { [Op.between]: [tanggal_mulai, tanggal_selesai] };
      dateTimeFilter = {
        [Op.between]: [
          `${tanggal_mulai} 00:00:00`,
          `${tanggal_selesai} 23:59:59`,
        ],
      };
      startD = tanggal_mulai;
      endD = tanggal_selesai;
    } else {
      const targetDate = tanggal || moment().tz(TIMEZONE).format('YYYY-MM-DD');
      dateFilter = targetDate;
      dateTimeFilter = {
        [Op.between]: [`${targetDate} 00:00:00`, `${targetDate} 23:59:59`],
      };
      startD = targetDate;
      endD = targetDate;
    }

    const [santriStats, absensiKelasStats, pegawaiStats, absensiPegawaiStats] =
      (await Promise.all([
        (async () => {
          const conn = await rawQuery.getConnection();

          const summaryQuery = `SELECT status, 
        COUNT(id_santri) AS count
        FROM santri WHERE id_cabang = :id_cabang AND id_kelas_mda IS NOT NULL GROUP BY status`;

          const rows: any = await conn.query(summaryQuery, {
            type: QueryTypes.SELECT,
            replacements: {
              id_cabang: id_cabang,
            },
          });
          return rows;
        })(),
        (async () => {
          const conn = await rawQuery.getConnection();

          const summaryQuery = `
        SELECT 
            aks.status_kehadiran, 
            COUNT(DISTINCT aks.id_santri) AS count
        FROM absen_kelas_santri aks 
        INNER JOIN santri s ON aks.id_santri = s.id_santri 
        WHERE s.id_cabang = :id_cabang AND s.id_kelas_mda IS NOT NULL 
          AND aks.tanggal BETWEEN :startperiod AND :endperiod
        GROUP BY aks.status_kehadiran`;

          const rows: any = await conn.query(summaryQuery, {
            type: QueryTypes.SELECT,
            replacements: {
              startperiod: startD,
              endperiod: endD,
              id_cabang: id_cabang,
            },
          });
          return rows;
        })(),
        (async () => {
          const conn = await rawQuery.getConnection();

          const summaryQuery = `SELECT o.lembaga_type, CASE WHEN id_pegawai IN (SELECT DISTINCT id_guru FROM jenis_guru WHERE id_guru IS NOT NULL) THEN 'GURU' ELSE 'PEGAWAI' END AS role, COUNT(id_pegawai) AS count 
        FROM pegawai LEFT JOIN orgunit o ON pegawai.id_orgunit = o.id_orgunit WHERE status_pegawai = 'Aktif' AND pegawai.deleted_at IS NULL AND o.id_cabang = :id_cabang
        GROUP BY role, o.lembaga_type`;

          const rows: any = await conn.query(summaryQuery, {
            type: QueryTypes.SELECT,
            replacements: {
              id_cabang: id_cabang,
            },
          });
          return rows;
        })(),
        AbsenHarianPegawai.findAll({
          attributes: [
            'status_kehadiran',
            [
              Sequelize.fn(
                'COUNT',
                Sequelize.literal('DISTINCT "AbsenHarianPegawai"."id_pegawai"')
              ),
              'count',
            ],
          ],
          where: {
            tanggal: dateFilter,
          },
          include: [
            {
              model: Pegawai,
              as: 'pegawai',
              attributes: [],
              required: true,
              include: [
                {
                  model: OrganizationUnit,
                  as: 'organizationUnit',
                  attributes: [],
                  required: true,
                  where: {
                    id_cabang: id_cabang,
                    lembaga_type: 'PESANTREN',
                  },
                },
              ],
            },
          ],
          group: ['status_kehadiran'],
          raw: true,
        }),
      ])) as any;

    let activeSantri = 0;
    let totalSantri = 0;
    for (const item of santriStats) {
      const countVal = parseInt(item.count, 10) || 0;
      const statusVal = parseInt(item.status, 10);
      if (statusVal == 1) {
        activeSantri = countVal;
      }
      if (statusVal != 9) {
        totalSantri += countVal;
      }
    }

    const persentaseActive =
      totalSantri > 0
        ? parseFloat(((activeSantri / totalSantri) * 100).toFixed(1))
        : 0;

    let totalKelasHadir = 0;
    let totalKelasIzin = 0;
    let totalKelasSakit = 0;
    let totalKelasAlfa = 0;

    for (const item of absensiKelasStats) {
      const countVal = parseInt(item.count, 10) || 0;
      if (item.status_kehadiran == 'Hadir') totalKelasHadir = countVal;
      else if (item.status_kehadiran == 'Izin') totalKelasIzin = countVal;
      else if (item.status_kehadiran == 'Sakit') totalKelasSakit = countVal;
      else if (item.status_kehadiran == 'Alfa') totalKelasAlfa = countVal;
    }

    let totalGuruAktif = 0;
    let totalGuruMdaAktif = 0;

    for (const item of pegawaiStats) {
      const countVal = parseInt(item.count, 10) || 0;
      if (item.lembaga_type === 'PESANTREN') {
        if (item.role === 'GURU') {
          totalGuruMdaAktif += countVal;
        }
      } else {
        if (item.role === 'GURU') {
          totalGuruAktif += countVal;
        }
      }
    }

    const persentaseKelasAbsensi =
      activeSantri > 0
        ? parseFloat(((totalKelasHadir / activeSantri) * 100).toFixed(1))
        : 0;
    const persentaseKelasIzin =
      activeSantri > 0
        ? parseFloat(((totalKelasIzin / activeSantri) * 100).toFixed(1))
        : 0;
    const persentaseKelasSakit =
      activeSantri > 0
        ? parseFloat(((totalKelasSakit / activeSantri) * 100).toFixed(1))
        : 0;
    const persentaseKelasAlfa =
      activeSantri > 0
        ? parseFloat(((totalKelasAlfa / activeSantri) * 100).toFixed(1))
        : 0;

    let totalPegawaiHadir = 0;
    let totalPegawaiIzin = 0;
    let totalPegawaiSakit = 0;
    let totalPegawaiAlfa = 0;

    for (const item of absensiPegawaiStats) {
      const countVal = parseInt(item.count, 10) || 0;
      if (item.status_kehadiran == 'Hadir') totalPegawaiHadir = countVal;
      else if (item.status_kehadiran == 'Izin') totalPegawaiIzin = countVal;
      else if (item.status_kehadiran == 'Sakit') totalPegawaiSakit = countVal;
      else if (item.status_kehadiran == 'Alfa') totalPegawaiAlfa = countVal;
    }

    const totalPegawaiAktifSum = totalGuruMdaAktif;

    const persentasePegawaiAbsensi =
      totalPegawaiAktifSum > 0
        ? parseFloat(
            ((totalPegawaiHadir / totalPegawaiAktifSum) * 100).toFixed(1)
          )
        : 0;
    const persentasePegawaiIzin =
      totalPegawaiAktifSum > 0
        ? parseFloat(
            ((totalPegawaiIzin / totalPegawaiAktifSum) * 100).toFixed(1)
          )
        : 0;
    const persentasePegawaiSakit =
      totalPegawaiAktifSum > 0
        ? parseFloat(
            ((totalPegawaiSakit / totalPegawaiAktifSum) * 100).toFixed(1)
          )
        : 0;
    const persentasePegawaiAlfa =
      totalPegawaiAktifSum > 0
        ? parseFloat(
            ((totalPegawaiAlfa / totalPegawaiAktifSum) * 100).toFixed(1)
          )
        : 0;

    return {
      total_santri: {
        aktif: activeSantri,
        keseluruhan: totalSantri,
        persentase: persentaseActive,
      },
      total_guru_aktif: totalPegawaiAktifSum,
      total_absensi_kelas: {
        hadir: totalKelasHadir,
        persentase: persentaseKelasAbsensi,
        izin: totalKelasIzin,
        persentase_izin: persentaseKelasIzin,
        sakit: totalKelasSakit,
        persentase_sakit: persentaseKelasSakit,
        alfa: totalKelasAlfa,
        persentase_alfa: persentaseKelasAlfa,
      },
      total_absensi_pegawai: {
        hadir: totalPegawaiHadir,
        persentase: persentasePegawaiAbsensi,
        izin: totalPegawaiIzin,
        persentase_izin: persentasePegawaiIzin,
        sakit: totalPegawaiSakit,
        persentase_sakit: persentasePegawaiSakit,
        alfa: totalPegawaiAlfa,
        persentase_alfa: persentasePegawaiAlfa,
      },
    };
  }

  public async getSummaryRumahTangga(
    tanggal?: string,
    tanggal_mulai?: string,
    tanggal_selesai?: string,
    id_cabang?: string
  ) {
    let dateFilter: any;
    let dateTimeFilter: any;
    let startD: string;
    let endD: string;

    if (tanggal_mulai && tanggal_selesai) {
      dateFilter = { [Op.between]: [tanggal_mulai, tanggal_selesai] };
      dateTimeFilter = {
        [Op.between]: [
          `${tanggal_mulai} 00:00:00`,
          `${tanggal_selesai} 23:59:59`,
        ],
      };
      startD = tanggal_mulai;
      endD = tanggal_selesai;
    } else {
      const targetDate = tanggal || moment().tz(TIMEZONE).format('YYYY-MM-DD');
      dateFilter = targetDate;
      dateTimeFilter = {
        [Op.between]: [`${targetDate} 00:00:00`, `${targetDate} 23:59:59`],
      };
      startD = targetDate;
      endD = targetDate;
    }

    const [inspeksiStats, temuanStats, inspeksiProgress, temuanProgress] =
      (await Promise.all([
        KebersihanInspeksi.findAll({
          include: [
            {
              model: Lokasi,
              as: 'lokasi',
              attributes: [],
              required: true,
              where: {
                jenis_lokasi: {
                  [Op.notIn]: ['Asrama', 'Kamar'],
                },
              },
            },
          ],
          attributes: [
            [Sequelize.fn('COUNT', Sequelize.col('id_inspeksi')), 'count'],
          ],
          where: { created_at: dateTimeFilter, id_cabang: id_cabang },
          raw: true,
        }),
        KebersihanTemuan.findAll({
          include: [
            {
              model: KebersihanInspeksi,
              as: 'kebersihan_inspeksi',
              attributes: [],
              required: true,
              where: {
                id_cabang: id_cabang,
              },
              include: [
                {
                  model: Lokasi,
                  as: 'lokasi',
                  attributes: [],
                  required: true,
                  where: {
                    jenis_lokasi: {
                      [Op.notIn]: ['Asrama', 'Kamar'],
                    },
                  },
                },
              ],
            },
          ],
          attributes: [
            [
              Sequelize.col('kebersihan_inspeksi.status_kondisi'),
              'status_kondisi',
            ],
            [Sequelize.fn('COUNT', Sequelize.col('id_temuan')), 'count'],
          ],
          where: {
            created_at: dateTimeFilter,
            status: { [Op.in]: [0, 1] },
          },
          group: [Sequelize.col('kebersihan_inspeksi.status_kondisi')],
          raw: true,
        }),
        (async () => {
          const conn = await rawQuery.getConnection();
          const todayStr = moment().tz(TIMEZONE).format('YYYY-MM-DD');
          const nowTimeStr = moment().tz(TIMEZONE).format('HH:mm:ss');
          const clampedEnd = endD > todayStr ? todayStr : endD;

          const idCabangFilter = id_cabang
            ? 'AND jik.id_cabang = :id_cabang'
            : '';
          const idCabangKiFilter = id_cabang
            ? 'AND ki.id_cabang = :id_cabang'
            : '';

          const summaryQuery = `
        WITH tanggal AS (
          SELECT generate_series(
              DATE :startperiod,
              DATE :endperiod,
              INTERVAL '1 day'
          )::date AS tanggal
        ),
        jadwal AS (
            SELECT DISTINCT ON (t.tanggal, jik.kode_slot, jik.id_petugas)
                t.tanggal,
                jik.id_jadwal,
                jik.id_petugas,
                jik.kode_slot,
                msw.jam_mulai,
                msw.jam_selesai
            FROM tanggal t
            JOIN jadwal_inspeksi_kebersihan jik
              ON jik.hari = EXTRACT(ISODOW FROM t.tanggal)
            JOIN pegawai p
              ON p.id_pegawai = jik.id_petugas
            LEFT JOIN master_slot_waktu msw
              ON msw.kode_slot = jik.kode_slot
            WHERE jik.is_active = true
              AND p.deleted_at IS NULL
              ${idCabangFilter}
        )
        SELECT
            COUNT(DISTINCT (j.tanggal, j.kode_slot, j.id_petugas)) AS total_jadwal,
            COUNT(DISTINCT (j.tanggal, j.kode_slot, j.id_petugas)) FILTER (WHERE ki.id_inspeksi IS NOT NULL) AS inspeksi,
            COUNT(DISTINCT j.id_petugas) AS total_petugas_inspeksi
        FROM jadwal j
        LEFT JOIN kebersihan_inspeksi ki
              ON ki.tanggal = j.tanggal
              AND ki.id_petugas = j.id_petugas
              ${idCabangKiFilter}
              AND (
                ki.id_jadwal = j.id_jadwal
                OR ki.kode_slot::text = j.kode_slot::text
                OR (
                  j.jam_mulai IS NOT NULL
                  AND j.jam_selesai IS NOT NULL
                  AND ki.waktu IS NOT NULL
                  AND (
                    (j.jam_mulai <= j.jam_selesai AND ki.waktu BETWEEN j.jam_mulai AND j.jam_selesai)
                    OR (j.jam_mulai > j.jam_selesai AND (ki.waktu >= j.jam_mulai OR ki.waktu <= j.jam_selesai))
                  )
                )
              )
        WHERE (
          j.tanggal < DATE :today
          OR ki.id_inspeksi IS NOT NULL
          OR j.jam_selesai IS NULL
          OR (j.jam_mulai <= j.jam_selesai AND TIME :nowtime >= j.jam_selesai)
        )
        `;

          const [rows]: any = await conn.query(summaryQuery, {
            type: QueryTypes.SELECT,
            replacements: {
              startperiod: startD,
              endperiod: clampedEnd,
              today: todayStr,
              nowtime: nowTimeStr,
              ...{ id_cabang: id_cabang },
            },
          });
          return rows;
        })(),
        KebersihanTemuan.findAll({
          include: [
            {
              model: KebersihanInspeksi,
              as: 'kebersihan_inspeksi',
              attributes: [],
              required: true,
              where: {
                id_cabang: id_cabang,
              },
              include: [
                {
                  model: Lokasi,
                  as: 'lokasi',
                  attributes: [],
                  required: true,
                  where: {
                    jenis_lokasi: {
                      [Op.notIn]: ['Asrama', 'Kamar'],
                    },
                  },
                },
              ],
            },
          ],
          attributes: [
            'status',
            [Sequelize.fn('COUNT', Sequelize.col('id_temuan')), 'count'],
          ],
          where: {
            created_at: dateTimeFilter,
          },
          group: ['status'],
          raw: true,
        }),
      ])) as any;

    let total_inspeksi = 0;
    for (const item of inspeksiStats) {
      const countVal = parseInt(item.count, 10) || 0;
      total_inspeksi += countVal;
    }

    let total_temuan = 0;
    let temuan_kotor = 0;
    let temuan_rusak = 0;
    for (const item of temuanStats) {
      const countVal = parseInt(item.count, 10) || 0;
      total_temuan += countVal;
      const statusKondisi =
        item.status_kondisi || item['kebersihan_inspeksi.status_kondisi'];
      if (statusKondisi === 'KOTOR') temuan_kotor = countVal;
      else if (statusKondisi === 'RUSAK') temuan_rusak = countVal;
    }

    const totalPetugasInspeksi =
      parseInt(String(inspeksiProgress?.total_petugas_inspeksi), 10) || 0;

    let total_belum_diproses = 0;
    let total_sedang_diproses = 0;
    let total_sudah_diproses = 0;
    let total_tidak_dapat_diproses = 0;

    for (const item of temuanProgress) {
      const status = item.status;
      if (status === 0) total_belum_diproses += 1;
      else if (status === 1) total_sedang_diproses += 1;
      else if (status === 2) total_sudah_diproses += 1;
      else if (status === 3) total_tidak_dapat_diproses += 1;
    }

    return {
      total_inspeksi,
      total_temuan,
      temuan_kotor,
      temuan_rusak,
      total_petugas_inspeksi: totalPetugasInspeksi,
      petugas_inspeksi_progress: {
        target: parseInt(inspeksiProgress?.total_jadwal, 10) || 0,
        actual: parseInt(inspeksiProgress?.inspeksi, 10) || 0,
      },
      total_belum_diproses,
      total_sedang_diproses,
      total_sudah_diproses,
      total_tidak_dapat_diproses,
    };
  }

  public async getSummaryKhodimul(
    tanggal?: string,
    tanggal_mulai?: string,
    tanggal_selesai?: string
  ) {
    let dateFilter: any;
    let dateTimeFilter: any;
    let startD: string;
    let endD: string;

    if (tanggal_mulai && tanggal_selesai) {
      dateFilter = { [Op.between]: [tanggal_mulai, tanggal_selesai] };
      dateTimeFilter = {
        [Op.between]: [
          `${tanggal_mulai} 00:00:00`,
          `${tanggal_selesai} 23:59:59`,
        ],
      };
      startD = tanggal_mulai;
      endD = tanggal_selesai;
    } else {
      const targetDate = tanggal || moment().tz(TIMEZONE).format('YYYY-MM-DD');
      dateFilter = targetDate;
      dateTimeFilter = {
        [Op.between]: [`${targetDate} 00:00:00`, `${targetDate} 23:59:59`],
      };
      startD = targetDate;
      endD = targetDate;
    }

    const [
      santriStats,
      pegawaiStats,
      temuanStats,
      petugasInspeksiStats,
      kelasStats,
      kamarStats,
      inspeksiStats,
    ] = (await Promise.all([
      (async () => {
        const conn = await rawQuery.getConnection();

        const summaryQuery = `SELECT status, 
        COUNT(id_santri) AS santri, 
        COUNT(id_kelas_formal) AS santri_formal, 
        COUNT(id_kelas_mda) AS santri_mda 
        FROM santri GROUP BY status`;

        const rows: any = await conn.query(summaryQuery, {
          type: QueryTypes.SELECT,
        });
        return rows;
      })(),
      (async () => {
        const conn = await rawQuery.getConnection();

        const summaryQuery = `SELECT o.lembaga_type, CASE WHEN id_pegawai IN (SELECT DISTINCT id_guru FROM jenis_guru WHERE id_guru IS NOT NULL) THEN 'GURU' ELSE 'PEGAWAI' END AS role, COUNT(id_pegawai) AS count 
        FROM pegawai LEFT JOIN orgunit o ON pegawai.id_orgunit = o.id_orgunit WHERE status_pegawai = 'Aktif' AND pegawai.deleted_at IS NULL
        GROUP BY role, o.lembaga_type`;

        const rows: any = await conn.query(summaryQuery, {
          type: QueryTypes.SELECT,
        });
        return rows;
      })(),
      KebersihanTemuan.findAll({
        include: [
          {
            model: KebersihanInspeksi,
            as: 'kebersihan_inspeksi',
            attributes: [],
            required: true,
          },
        ],
        attributes: [
          [
            Sequelize.col('kebersihan_inspeksi.status_kondisi'),
            'status_kondisi',
          ],
          [Sequelize.fn('COUNT', Sequelize.col('id_temuan')), 'count'],
        ],
        where: {
          created_at: dateTimeFilter,
          status: { [Op.in]: [0, 1] },
        },
        group: [Sequelize.col('kebersihan_inspeksi.status_kondisi')],
        raw: true,
      }),
      (async () => {
        const conn = await rawQuery.getConnection();

        const summaryQuery = `SELECT COUNT(DISTINCT id_petugas) 
        FROM jadwal_inspeksi_kebersihan WHERE is_active = true`;

        const [rows]: any = await conn.query(summaryQuery, {
          type: QueryTypes.SELECT,
        });
        return rows;
      })(),
      (async () => {
        const conn = await rawQuery.getConnection();

        const summaryQuery = `
        SELECT 
            'santri_formal' AS kelompok,
            aks.status_kehadiran, 
            COUNT(DISTINCT aks.id_santri) AS count
        FROM absen_kelas_santri aks 
        INNER JOIN santri s ON aks.id_santri = s.id_santri 
        WHERE s.id_kelas_formal IS NOT NULL 
          AND aks.tanggal BETWEEN :startperiod AND :endperiod
        GROUP BY aks.status_kehadiran

        UNION ALL

        SELECT 
            'santri_mda' AS kelompok,
            aks.status_kehadiran, 
            COUNT(DISTINCT aks.id_santri) AS count
        FROM absen_kelas_santri aks 
        INNER JOIN santri s ON aks.id_santri = s.id_santri 
        WHERE s.id_kelas_mda IS NOT NULL 
          AND aks.tanggal BETWEEN :startperiod AND :endperiod
        GROUP BY aks.status_kehadiran`;

        const rows: any = await conn.query(summaryQuery, {
          type: QueryTypes.SELECT,
          replacements: {
            startperiod: startD,
            endperiod: endD,
          },
        });
        return rows;
      })(),
      (async () => {
        const conn = await rawQuery.getConnection();

        const summaryQuery = `SELECT ahs.status_kehadiran, 
        COUNT(DISTINCT ahs.id_santri) AS count 
        FROM absen_harian_santri ahs 
        WHERE ahs.tanggal BETWEEN :startperiod AND :endperiod  
        GROUP BY ahs.status_kehadiran`;

        const rows: any = await conn.query(summaryQuery, {
          type: QueryTypes.SELECT,
          replacements: {
            startperiod: startD,
            endperiod: endD,
          },
        });
        return rows;
      })(),
      KebersihanInspeksi.findAll({
        include: [
          {
            model: Lokasi,
            as: 'lokasi',
            attributes: [],
            required: true,
            where: {
              jenis_lokasi: {
                [Op.notIn]: ['Asrama', 'Kamar'],
              },
            },
          },
        ],
        attributes: [
          [Sequelize.fn('COUNT', Sequelize.col('id_inspeksi')), 'count'],
        ],
        where: { created_at: dateTimeFilter },
        raw: true,
      }),
    ])) as any;

    let activeSantri = 0;
    let activeSantriFormal = 0;
    let activeSantriMda = 0;
    let totalSantri = 0;
    let totalSantriFormal = 0;
    let totalSantriMda = 0;
    for (const item of santriStats) {
      const countVal = parseInt(item.santri, 10) || 0;
      const countValFormal = parseInt(item.santri_formal, 10) || 0;
      const countValMda = parseInt(item.santri_mda, 10) || 0;
      const statusVal = parseInt(item.status, 10);
      if (statusVal == 1) {
        activeSantri = countVal;
        activeSantriFormal = countValFormal;
        activeSantriMda = countValMda;
      }
      if (statusVal != 9) {
        totalSantri += countVal;
        totalSantriFormal += countValFormal;
        totalSantriMda += countValMda;
      }
    }

    let totalGuruAktif = 0;
    let totalGuruFormalAktif = 0;
    let totalGuruMdaAktif = 0;
    let totalPegawaiAktif = 0;
    let totalPegawaiFormalAktif = 0;
    let totalPegawaiMdaAktif = 0;

    for (const item of pegawaiStats) {
      const countVal = parseInt(item.count, 10) || 0;
      if (item.lembaga_type === 'FORMAL') {
        if (item.role === 'GURU') {
          totalGuruFormalAktif += countVal;
        } else if (item.role === 'PEGAWAI') {
          totalPegawaiFormalAktif += countVal;
        }
      } else if (item.lembaga_type === 'PESANTREN') {
        if (item.role === 'GURU') {
          totalGuruMdaAktif += countVal;
        } else if (item.role === 'PEGAWAI') {
          totalPegawaiMdaAktif += countVal;
        }
      } else {
        if (item.role === 'GURU') {
          totalGuruAktif += countVal;
        } else if (item.role === 'PEGAWAI') {
          totalPegawaiAktif += countVal;
        }
      }
    }

    const totalPegawaiAktifSum =
      totalGuruAktif +
      totalPegawaiAktif +
      totalGuruFormalAktif +
      totalPegawaiFormalAktif +
      totalGuruMdaAktif +
      totalPegawaiMdaAktif;

    let total_temuan = 0;
    let temuan_kotor = 0;
    let temuan_rusak = 0;
    for (const item of temuanStats) {
      const countVal = parseInt(item.count, 10) || 0;
      total_temuan += countVal;
      const statusKondisi =
        item.status_kondisi || item['kebersihan_inspeksi.status_kondisi'];
      if (statusKondisi === 'KOTOR') temuan_kotor = countVal;
      else if (statusKondisi === 'RUSAK') temuan_rusak = countVal;
    }

    const totalPetugasInspeksi = parseInt(petugasInspeksiStats?.count, 10) || 0;
    const totalInspeksi = parseInt(inspeksiStats[0]?.count, 10) || 0;

    let totalHadir = 0;
    let totalHadirFormal = 0;
    let totalHadirMDA = 0;
    for (const item of kelasStats) {
      const countVal = parseInt(item.count, 10) || 0;
      if (item.kelompok === 'santri_formal') {
        if (item.status_kehadiran == 'Hadir') {
          totalHadirFormal += countVal;
        }
      } else if (item.kelompok === 'santri_mda') {
        if (item.status_kehadiran == 'Hadir') {
          totalHadirMDA += countVal;
        }
      }
    }

    for (const item of kamarStats) {
      const countVal = parseInt(item.count, 10) || 0;
      if (item.status_kehadiran == 'Hadir') {
        totalHadir += countVal;
      }
    }

    return [
      {
        title: 'Kepesantrenan',
        icon: 'tabler-home',
        url: `/dashboards/khodimul/kepesantrenan?tanggal_mulai=${tanggal_mulai}&tanggal_selesai=${tanggal_selesai}`,
        data: [
          {
            title: 'Total Santri',
            value: activeSantri.toLocaleString('id-ID'),
            color: '#28C76F',
          },
          {
            title: 'Total Pegawai',
            value: totalPegawaiAktifSum.toLocaleString('id-ID'),
            color: '#00BAD1',
          },
          {
            title: 'Total Absen Kamar',
            value: totalHadir.toLocaleString('id-ID'),
            color: '#FF9F43',
          },
        ],
      },
      {
        title: 'Pendidikan Formal',
        icon: 'tabler-school',
        url: `/dashboards/khodimul/formal?tanggal_mulai=${tanggal_mulai}&tanggal_selesai=${tanggal_selesai}`,
        data: [
          {
            title: 'Total Santri',
            value: activeSantriFormal.toLocaleString('id-ID'),
            color: '#28C76F',
          },
          {
            title: 'Total Guru',
            value: totalGuruFormalAktif.toLocaleString('id-ID'),
            color: '#00BAD1',
          },
          {
            title: 'Total Absen Kelas',
            value: totalHadirFormal.toLocaleString('id-ID'),
            color: '#FF9F43',
          },
        ],
      },
      {
        title: 'Pendidikan Non-Formal',
        icon: 'tabler-book',
        url: `/dashboards/khodimul/non-formal?tanggal_mulai=${tanggal_mulai}&tanggal_selesai=${tanggal_selesai}`,
        data: [
          {
            title: 'Total Santri',
            value: activeSantriMda.toLocaleString('id-ID'),
            color: '#28C76F',
          },
          {
            title: 'Total Guru',
            value: totalGuruMdaAktif.toLocaleString('id-ID'),
            color: '#00BAD1',
          },
          {
            title: 'Total Absen Kelas',
            value: totalHadirMDA.toLocaleString('id-ID'),
            color: '#FF9F43',
          },
        ],
      },
      {
        title: 'Kerumahtanggaan',
        icon: 'tabler-building',
        url: `/dashboards/khodimul/rumah-tangga?tanggal_mulai=${tanggal_mulai}&tanggal_selesai=${tanggal_selesai}`,
        data: [
          {
            title: 'Total Petugas Inspeksi',
            value: totalPetugasInspeksi.toLocaleString('id-ID'),
            color: '#28C76F',
          },
          {
            title: 'Total Inspeksi',
            value: totalInspeksi.toLocaleString('id-ID'),
            color: '#00BAD1',
          },
          {
            title: 'Total Temuan',
            value: total_temuan.toLocaleString('id-ID'),
            color: '#FF9F43',
          },
        ],
      },
      {
        title: 'Keuangan',
        icon: 'tabler-building-bank',
        data: [],
      },
    ];
  }

  public async getSummaryExecutive(
    tanggal?: string,
    tanggal_mulai?: string,
    tanggal_selesai?: string
  ) {
    // Each pillar uses the snapshot defined by its level-two query.
    const pillars = [
      {
        file: 'kepesantrenan-level-two.sql',
        performance: 'performa_kepesantrenan',
        name: 'Kepesantrenan',
        code: 'KEPESANTRENAN',
      },
      {
        file: 'formal-level-two.sql',
        performance: 'performa_pendidikan_formal',
        name: 'Pendidikan Formal',
        code: 'PENDIDIKAN_FORMAL',
      },
      {
        file: 'non-formal-level-two.sql',
        performance: 'performa_pendidikan_mda',
        name: 'Pend. Non-Formal',
        code: 'PENDIDIKAN_NON_FORMAL',
      },
      {
        file: 'keuangan-level-two.sql',
        name: 'Keuangan',
        code: 'KEUANGAN',
      },
    ];
    const conn = await rawQuery.getConnection();

    const [pesantren, formal, nonFormal, keuangan] = await Promise.all(
      pillars.map(async (pillar) => {
        const levelTwoQuery = fs
          .readFileSync(
            path.join(process.cwd(), 'src/database/sql', pillar.file),
            'utf8'
          )
          .trim()
          .replace(/;$/, '');

        const metrics = pillar.performance
          ? `COALESCE((dashboard.${pillar.performance}->>'performa_total')::numeric, 0.0) AS score`
          : `LEAST(100, GREATEST(0, COALESCE((
               dashboard.session_1_target_pencapaian #>>
               '{komponen_2_pencapaian_akun_bert_target,pencapaian_target_penuh_persen}'
             )::numeric, 0))) AS score,
             dashboard.session_4_anggaran::jsonb - 'detail' AS ringkasan_anggaran`;

        return conn.query<{ tanggal: string | null }>(
          `SELECT
              dashboard.tanggal_dashboard AS tanggal,
              :nama_pilar AS nama_pilar,
              :kode_pilar AS kode_pilar,
              ${metrics}
           FROM (${levelTwoQuery}) AS dashboard`,
          {
            type: QueryTypes.SELECT,
            replacements: {
              nama_pilar: pillar.name,
              kode_pilar: pillar.code,
            },
          }
        );
      })
    );

    const executiveStats = [...pesantren, ...formal, ...nonFormal];
    const dashboardDate = executiveStats[0]?.tanggal ?? null;

    return [
      ...executiveStats,
      {
        tanggal: dashboardDate,
        nama_pilar: 'Kerumahtanggaan',
        score: 0.0,
        kode_pilar: 'KERUMAHTANGGAAN',
      },
      ...keuangan,
    ];
  }

  public async rekonsiliasiJurnalKelas(limit?: number) {
    const startTime = Date.now();

    const parseTimeToSeconds = (timeVal?: string | null): number | null => {
      if (!timeVal) return null;
      const parts = String(timeVal).trim().split(':').map(Number);
      if (parts.length < 2 || parts.some((n) => Number.isNaN(n))) return null;
      const [h, m, s = 0] = parts;
      return h * 3600 + m * 60 + s;
    };

    const activeTa = await TahunAjaran.findOne({
      where: { status: 'Aktif' },
      raw: true,
    });

    const jadwalWhere: any = {
      status: 'Aktif',
      ...(activeTa?.id_tahunajaran
        ? { id_tahunajaran: activeTa.id_tahunajaran }
        : {}),
      [Op.and]: [
        {
          [Op.or]: [
            { '$kelas_formal.status$': 'Aktif' },
            { '$kelas_mda.status$': 'Aktif' },
          ],
        },
      ],
    };

    const [
      allJadwalsRaw,
      allJamPelajarans,
      allJenisGurus,
      allResources,
      allResourceRoles,
      totalUnlinkedInDb,
      unlinkedJurnals,
    ] = await Promise.all([
      JadwalPelajaran.findAll({
        where: jadwalWhere,
        include: [
          {
            model: KelasFormal,
            as: 'kelas_formal',
            required: false,
            attributes: ['id_kelas', 'status'],
          },
          {
            model: KelasMda,
            as: 'kelas_mda',
            required: false,
            attributes: ['id_kelas_mda', 'status'],
          },
        ],
      }),
      JamPelajaran.findAll({
        attributes: ['id_jampel', 'mulai', 'selesai'],
        raw: true,
      }),
      JenisGuru.findAll({ raw: true }),
      AppResource.findAll({
        attributes: ['resource_id', 'id_eksternal', 'status'],
        raw: true,
      }),
      AppResourceRole.findAll({
        attributes: ['resource_id', 'id_pegawai', 'status'],
        raw: true,
      }),
      JurnalKelas.count({ where: { id_jadwal: null } }),
      JurnalKelas.findAll({
        where: { id_jadwal: null },
        ...(limit && limit > 0 ? { limit } : {}),
      }),
    ]);

    const allJadwals = allJadwalsRaw.map((j: any) =>
      j.toJSON ? j.toJSON() : j
    );

    const jampelMap = new Map<
      string,
      { mulaiSec: number | null; selesaiSec: number | null }
    >();
    for (const jp of allJamPelajarans as any[]) {
      jampelMap.set(jp.id_jampel, {
        mulaiSec: parseTimeToSeconds(jp.mulai),
        selesaiSec: parseTimeToSeconds(jp.selesai),
      });
    }

    // Build 1-to-Many lookup maps (mendukung 1 akun resource dengan banyak id_pegawai)
    const resourceToPegawais = new Map<string, Set<string>>();
    const resourcePrimaryPegawai = new Map<string, string>();
    const pegawaiToActiveResource = new Map<string, string>();

    const addResourcePegawai = (
      resourceId?: string | null,
      pegawaiId?: string | null
    ) => {
      if (!resourceId || !pegawaiId) return;
      if (!resourceToPegawais.has(resourceId)) {
        resourceToPegawais.set(resourceId, new Set<string>());
      }
      resourceToPegawais.get(resourceId)!.add(pegawaiId);
    };

    const activeResourceIds = new Set(
      (allResources as any[])
        .filter((r) => r.status === 'A')
        .map((r) => r.resource_id)
    );

    // 1. Map dari AppResourceRole (multi-pegawai system)
    for (const rr of allResourceRoles as any[]) {
      if (rr.id_pegawai) {
        addResourcePegawai(rr.resource_id, rr.id_pegawai);
        if (
          rr.status === 'ACTIVE' &&
          activeResourceIds.has(rr.resource_id) &&
          !pegawaiToActiveResource.has(rr.id_pegawai)
        ) {
          pegawaiToActiveResource.set(rr.id_pegawai, rr.resource_id);
        }
      }
    }

    // 2. Map dari AppResource (legacy 1-to-1 id_eksternal)
    for (const r of allResources as any[]) {
      if (r.id_eksternal) {
        addResourcePegawai(r.resource_id, r.id_eksternal);
        resourcePrimaryPegawai.set(r.resource_id, r.id_eksternal);
        if (r.status === 'A' && !pegawaiToActiveResource.has(r.id_eksternal)) {
          pegawaiToActiveResource.set(r.id_eksternal, r.resource_id);
        }
      }
    }

    const conn = await rawQuery.getConnection();

    const chunkArray = <T>(items: T[], size: number): T[][] => {
      const chunks: T[][] = [];
      for (let i = 0; i < items.length; i += size) {
        chunks.push(items.slice(i, i + size));
      }
      return chunks;
    };

    // Reconcile id_petugas pada jurnal_kelas yang masih menunjuk ke app_resource nonaktif (status = 'D') secara bulk
    let totalPetugasReconciled = 0;
    try {
      const inactiveToActiveMap = new Map<string, string>();
      for (const r of allResources as any[]) {
        if (r.status !== 'D') continue;
        const primaryPegawaiId = resourcePrimaryPegawai.get(r.resource_id);
        const candidatePegawais = primaryPegawaiId
          ? [primaryPegawaiId]
          : Array.from(resourceToPegawais.get(r.resource_id) || []);

        for (const pId of candidatePegawais) {
          const activeResourceId = pegawaiToActiveResource.get(pId);
          if (activeResourceId && activeResourceId !== r.resource_id) {
            inactiveToActiveMap.set(r.resource_id, activeResourceId);
            break;
          }
        }
      }

      const petugasPairs = Array.from(inactiveToActiveMap.entries());
      for (const batch of chunkArray(petugasPairs, 300)) {
        const valuesPlaceholders = batch
          .map((_, idx) => `(:old_${idx}, :new_${idx})`)
          .join(', ');
        const replacements: Record<string, string> = {};
        batch.forEach(([oldId, newId], idx) => {
          replacements[`old_${idx}`] = oldId;
          replacements[`new_${idx}`] = newId;
        });

        const [, meta]: any = await conn.query(
          `
          UPDATE public.jurnal_kelas AS jk
          SET id_petugas = v.new_petugas,
              updated_at = NOW()
          FROM (VALUES ${valuesPlaceholders}) AS v(old_petugas, new_petugas)
          WHERE jk.id_petugas = v.old_petugas;
          `,
          { replacements }
        );
        totalPetugasReconciled += Number(meta?.rowCount || 0);
      }
    } catch (petugasErr) {
      console.error('Error reconciling inactive id_petugas:', petugasErr);
    }

    const gmapelToGuru = new Map<string, string>();
    const guruToGmapels = new Map<string, string[]>();
    for (const g of allJenisGurus as any[]) {
      if (g.id_guru) {
        gmapelToGuru.set(g.id_jenisguru, g.id_guru);
        const arr = guruToGmapels.get(g.id_guru) || [];
        arr.push(g.id_jenisguru);
        guruToGmapels.set(g.id_guru, arr);
      }
    }

    const jadwalById = new Map<string, any>();
    const classHariMap = new Map<string, any[]>();
    const directMap = new Map<string, any>(); // key: class_jam_hari
    const teacherClassMap = new Map<string, any>(); // key: class_gmapel_hari
    const teacherJamMap = new Map<string, any>(); // key: jam_gmapel_hari

    for (const j of allJadwals) {
      const jpTime = jampelMap.get(j.id_jam_pelajaran);
      const enriched = {
        ...j,
        id_guru: gmapelToGuru.get(j.id_gmapel) || null,
        mulaiSec: jpTime?.mulaiSec ?? null,
        selesaiSec: jpTime?.selesaiSec ?? null,
      };
      jadwalById.set(j.id_jadwal, enriched);

      const classHariKey = `${j.id_kelas}_${j.hari}`;
      if (!classHariMap.has(classHariKey)) {
        classHariMap.set(classHariKey, []);
      }
      classHariMap.get(classHariKey)!.push(enriched);

      directMap.set(`${j.id_kelas}_${j.id_jam_pelajaran}_${j.hari}`, enriched);
      teacherClassMap.set(`${j.id_kelas}_${j.id_gmapel}_${j.hari}`, enriched);
      teacherJamMap.set(
        `${j.id_jam_pelajaran}_${j.id_gmapel}_${j.hari}`,
        enriched
      );
    }

    interface JurnalUpdateItem {
      id_jurnal: string;
      id_jadwal: string;
      id_lokasi: string;
      id_jam_pelajaran: string;
      syncAbsen: boolean;
    }

    const pendingJurnalUpdates: JurnalUpdateItem[] = [];

    // Koreksi jurnal yang sebelumnya salah tertaut ke guru lain di kelas yang sama
    // padahal petugas memiliki jadwal mengajar sendiri pada jam_mulai tersebut
    let totalMislinkedRepaired = 0;
    try {
      const linkedJurnals = await JurnalKelas.findAll({
        where: {
          id_jadwal: { [Op.ne]: null },
        },
        attributes: [
          'id_jurnal',
          'id_jadwal',
          'id_petugas',
          'id_lokasi',
          'id_jam_pelajaran',
          'tanggal',
          'jam_mulai',
        ],
        raw: true,
        ...(limit && limit > 0 ? { limit } : {}),
      });

      for (const jurnal of linkedJurnals as any[]) {
        if (!jurnal.id_jadwal || !jurnal.id_lokasi || !jurnal.jam_mulai)
          continue;

        const currentJadwal = jadwalById.get(jurnal.id_jadwal);
        if (!currentJadwal) continue;

        const petugasPegawais =
          resourceToPegawais.get(jurnal.id_petugas) ||
          new Set<string>([jurnal.id_petugas]);

        if (
          currentJadwal.id_guru &&
          petugasPegawais.has(currentJadwal.id_guru)
        ) {
          continue;
        }

        const jmSec = parseTimeToSeconds(jurnal.jam_mulai);
        if (jmSec === null) continue;

        const isOutsideCurrentJadwal =
          currentJadwal.mulaiSec !== null &&
          currentJadwal.selesaiSec !== null &&
          (jmSec < currentJadwal.mulaiSec - 300 ||
            jmSec > currentJadwal.selesaiSec);

        if (!isOutsideCurrentJadwal) continue;

        const hari = helper.getHari(jurnal.tanggal);
        const classSchedules =
          classHariMap.get(`${jurnal.id_lokasi}_${hari}`) || [];

        const ownMatchingJadwal = classSchedules.find(
          (cs) =>
            cs.id_guru &&
            petugasPegawais.has(cs.id_guru) &&
            cs.mulaiSec !== null &&
            cs.selesaiSec !== null &&
            jmSec >= cs.mulaiSec - 300 &&
            jmSec <= cs.selesaiSec
        );

        if (
          ownMatchingJadwal &&
          ownMatchingJadwal.id_jadwal !== jurnal.id_jadwal
        ) {
          pendingJurnalUpdates.push({
            id_jurnal: jurnal.id_jurnal,
            id_jadwal: ownMatchingJadwal.id_jadwal,
            id_lokasi: jurnal.id_lokasi,
            id_jam_pelajaran: ownMatchingJadwal.id_jam_pelajaran,
            syncAbsen:
              ownMatchingJadwal.id_jam_pelajaran !== jurnal.id_jam_pelajaran,
          });
          totalMislinkedRepaired += 1;
        }
      }
    } catch (repairErr) {
      console.error('Error repairing mislinked jurnal_kelas:', repairErr);
    }

    let totalDirectMatch = 0;
    let totalTeacherClassMatch = 0;
    let totalTeacherJamMatch = 0;
    let totalSantriPlacementMatch = 0;
    let totalUnresolved = 0;

    const unresolvedStep5Candidates: Array<{
      jurnal: any;
      hari: string;
      jmSec: number | null;
      gmapelIds: string[];
    }> = [];

    for (const jurnalModel of unlinkedJurnals) {
      const jurnal = jurnalModel.toJSON ? jurnalModel.toJSON() : jurnalModel;
      const hari = helper.getHari(jurnal.tanggal);
      const jmSec = parseTimeToSeconds(jurnal.jam_mulai);
      const petugasPegawais =
        resourceToPegawais.get(jurnal.id_petugas) ||
        new Set<string>([jurnal.id_petugas]);

      const gmapelIds: string[] = [];
      for (const pId of petugasPegawais) {
        const list = guruToGmapels.get(pId) || [];
        for (const gm of list) {
          if (!gmapelIds.includes(gm)) gmapelIds.push(gm);
        }
      }

      const classSchedules = jurnal.id_lokasi
        ? classHariMap.get(`${jurnal.id_lokasi}_${hari}`) || []
        : [];

      // 1. Exact match pada jadwal milik guru petugas sendiri (kelas + jam_pelajaran + hari)
      const ownExact = classSchedules.find(
        (cs) =>
          cs.id_jam_pelajaran === jurnal.id_jam_pelajaran &&
          cs.id_guru &&
          petugasPegawais.has(cs.id_guru)
      );
      if (ownExact) {
        pendingJurnalUpdates.push({
          id_jurnal: jurnal.id_jurnal,
          id_jadwal: ownExact.id_jadwal,
          id_lokasi: jurnal.id_lokasi,
          id_jam_pelajaran: jurnal.id_jam_pelajaran,
          syncAbsen: false,
        });
        totalDirectMatch += 1;
        continue;
      }

      // 2. Match berdasarkan jadwal milik guru petugas sendiri di kelas & hari yang sama (mis. JAM01 vs JAM03FULL)
      const ownClassCandidates = classSchedules.filter(
        (cs) => cs.id_guru && petugasPegawais.has(cs.id_guru)
      );
      if (ownClassCandidates.length > 0) {
        const foundOwnByTime =
          ownClassCandidates.find(
            (cs) =>
              jmSec !== null &&
              cs.mulaiSec !== null &&
              cs.selesaiSec !== null &&
              jmSec >= cs.mulaiSec - 900 &&
              jmSec <= cs.selesaiSec + 300
          ) || ownClassCandidates[0];

        if (foundOwnByTime) {
          pendingJurnalUpdates.push({
            id_jurnal: jurnal.id_jurnal,
            id_jadwal: foundOwnByTime.id_jadwal,
            id_lokasi: jurnal.id_lokasi,
            id_jam_pelajaran: foundOwnByTime.id_jam_pelajaran,
            syncAbsen:
              foundOwnByTime.id_jam_pelajaran !== jurnal.id_jam_pelajaran,
          });
          totalTeacherClassMatch += 1;
          continue;
        }
      }

      // 3. Guru pengganti: petugas tidak punya jadwal di kelas ini pada hari tersebut -> cocokkan ke jadwal kelas
      const subExact = directMap.get(
        `${jurnal.id_lokasi}_${jurnal.id_jam_pelajaran}_${hari}`
      );
      if (subExact) {
        pendingJurnalUpdates.push({
          id_jurnal: jurnal.id_jurnal,
          id_jadwal: subExact.id_jadwal,
          id_lokasi: jurnal.id_lokasi,
          id_jam_pelajaran: jurnal.id_jam_pelajaran,
          syncAbsen: false,
        });
        totalDirectMatch += 1;
        continue;
      }

      const subByTime = classSchedules.find(
        (cs) =>
          jmSec !== null &&
          cs.mulaiSec !== null &&
          cs.selesaiSec !== null &&
          jmSec >= cs.mulaiSec - 600 &&
          jmSec <= cs.selesaiSec
      );
      if (subByTime) {
        pendingJurnalUpdates.push({
          id_jurnal: jurnal.id_jurnal,
          id_jadwal: subByTime.id_jadwal,
          id_lokasi: jurnal.id_lokasi,
          id_jam_pelajaran: subByTime.id_jam_pelajaran,
          syncAbsen: subByTime.id_jam_pelajaran !== jurnal.id_jam_pelajaran,
        });
        totalDirectMatch += 1;
        continue;
      }

      // 4. Match berdasarkan Teacher (semua role pegawai) + Jam + Hari
      if (gmapelIds.length > 0) {
        let foundByTeacherJam: any = null;
        for (const g of gmapelIds) {
          foundByTeacherJam = teacherJamMap.get(
            `${jurnal.id_jam_pelajaran}_${g}_${hari}`
          );
          if (foundByTeacherJam) break;
        }

        if (foundByTeacherJam) {
          pendingJurnalUpdates.push({
            id_jurnal: jurnal.id_jurnal,
            id_jadwal: foundByTeacherJam.id_jadwal,
            id_lokasi: foundByTeacherJam.id_kelas,
            id_jam_pelajaran: jurnal.id_jam_pelajaran,
            syncAbsen: foundByTeacherJam.id_kelas !== jurnal.id_lokasi,
          });
          totalTeacherJamMatch += 1;
          continue;
        }
      }

      // Kumpulkan kandidat Step 5 agar di-query secara bulk (tanpa N+1 query)
      unresolvedStep5Candidates.push({ jurnal, hari, jmSec, gmapelIds });
    }

    // 5. Bulk lookup Penempatan Kelas Santri untuk sisa jurnal yang belum cocok
    if (unresolvedStep5Candidates.length > 0) {
      const step5JurnalIds = unresolvedStep5Candidates.map(
        (c) => c.jurnal.id_jurnal
      );

      const allStep5Absens = await AbsenKelasSantri.findAll({
        where: {
          id_jurnal: { [Op.in]: step5JurnalIds },
          is_deleted: false,
        },
        attributes: ['id_jurnal', 'id_santri'],
        raw: true,
      });

      const jurnalToSantriSet = new Map<string, Set<string>>();
      const allStep5SantriIds = new Set<string>();
      for (const ab of allStep5Absens as any[]) {
        if (!ab.id_jurnal || !ab.id_santri) continue;
        if (!jurnalToSantriSet.has(ab.id_jurnal)) {
          jurnalToSantriSet.set(ab.id_jurnal, new Set<string>());
        }
        const sSet = jurnalToSantriSet.get(ab.id_jurnal)!;
        if (sSet.size < 15) {
          sSet.add(ab.id_santri);
          allStep5SantriIds.add(ab.id_santri);
        }
      }

      const santriToClasses = new Map<string, Set<string>>();
      if (allStep5SantriIds.size > 0) {
        const allPlacements = await PenempatanKelasSantri.findAll({
          where: {
            id_santri: { [Op.in]: Array.from(allStep5SantriIds) },
            status: 'Aktif',
          },
          attributes: ['id_santri', 'id_kelas_formal', 'id_kelas_mda'],
          raw: true,
        });

        for (const p of allPlacements as any[]) {
          if (!p.id_santri) continue;
          if (!santriToClasses.has(p.id_santri)) {
            santriToClasses.set(p.id_santri, new Set<string>());
          }
          const cSet = santriToClasses.get(p.id_santri)!;
          if (p.id_kelas_formal) cSet.add(p.id_kelas_formal);
          if (p.id_kelas_mda) cSet.add(p.id_kelas_mda);
        }
      }

      for (const {
        jurnal,
        hari,
        jmSec,
        gmapelIds,
      } of unresolvedStep5Candidates) {
        const santriSet = jurnalToSantriSet.get(jurnal.id_jurnal);
        const candidateClassIds = new Set<string>();
        if (santriSet) {
          for (const sId of santriSet) {
            const cSet = santriToClasses.get(sId);
            if (cSet) {
              for (const cId of cSet) candidateClassIds.add(cId);
            }
          }
        }

        let matched = false;
        for (const candidateId of candidateClassIds) {
          let foundCandidateJadwal: any = null;
          if (gmapelIds.length > 0) {
            for (const g of gmapelIds) {
              foundCandidateJadwal = teacherClassMap.get(
                `${candidateId}_${g}_${hari}`
              );
              if (foundCandidateJadwal) break;
            }
          }
          if (!foundCandidateJadwal) {
            foundCandidateJadwal =
              directMap.get(
                `${candidateId}_${jurnal.id_jam_pelajaran}_${hari}`
              ) ||
              (classHariMap.get(`${candidateId}_${hari}`) || []).find(
                (cs) =>
                  jmSec !== null &&
                  cs.mulaiSec !== null &&
                  cs.selesaiSec !== null &&
                  jmSec >= cs.mulaiSec - 600 &&
                  jmSec <= cs.selesaiSec
              );
          }

          if (foundCandidateJadwal) {
            pendingJurnalUpdates.push({
              id_jurnal: jurnal.id_jurnal,
              id_jadwal: foundCandidateJadwal.id_jadwal,
              id_lokasi: candidateId,
              id_jam_pelajaran: foundCandidateJadwal.id_jam_pelajaran,
              syncAbsen: true,
            });
            totalSantriPlacementMatch += 1;
            matched = true;
            break;
          }
        }

        if (!matched) {
          totalUnresolved += 1;
        }
      }
    }

    // Eksekusi bulk UPDATE ke jurnal_kelas dan absen_kelas_santri dalam batch per 300 baris
    for (const batch of chunkArray(pendingJurnalUpdates, 300)) {
      const valuesPlaceholders = batch
        .map((_, idx) => `(:jrn_${idx}, :jdw_${idx}, :lok_${idx}, :jmp_${idx})`)
        .join(', ');
      const replacements: Record<string, any> = {};
      batch.forEach((item, idx) => {
        replacements[`jrn_${idx}`] = item.id_jurnal;
        replacements[`jdw_${idx}`] = item.id_jadwal;
        replacements[`lok_${idx}`] = item.id_lokasi;
        replacements[`jmp_${idx}`] = item.id_jam_pelajaran;
      });

      await conn.query(
        `
        UPDATE public.jurnal_kelas AS jk
        SET id_jadwal = v.id_jadwal,
            id_lokasi = COALESCE(v.id_lokasi, jk.id_lokasi),
            id_jam_pelajaran = COALESCE(v.id_jam_pelajaran, jk.id_jam_pelajaran),
            updated_at = NOW()
        FROM (VALUES ${valuesPlaceholders}) AS v(id_jurnal, id_jadwal, id_lokasi, id_jam_pelajaran)
        WHERE jk.id_jurnal = v.id_jurnal;
        `,
        { replacements }
      );
    }

    const absenSyncUpdates = pendingJurnalUpdates.filter((u) => u.syncAbsen);
    for (const batch of chunkArray(absenSyncUpdates, 300)) {
      const valuesPlaceholders = batch
        .map((_, idx) => `(:jrn_${idx}, :lok_${idx}, :jmp_${idx})`)
        .join(', ');
      const replacements: Record<string, any> = {};
      batch.forEach((item, idx) => {
        replacements[`jrn_${idx}`] = item.id_jurnal;
        replacements[`lok_${idx}`] = item.id_lokasi;
        replacements[`jmp_${idx}`] = item.id_jam_pelajaran;
      });

      try {
        await conn.query(
          `
          UPDATE public.absen_kelas_santri AS aks
          SET id_lokasi = COALESCE(v.id_lokasi, aks.id_lokasi),
              id_jam_pelajaran = COALESCE(v.id_jam_pelajaran, aks.id_jam_pelajaran),
              updated_at = NOW()
          FROM (VALUES ${valuesPlaceholders}) AS v(id_jurnal, id_lokasi, id_jam_pelajaran)
          WHERE aks.id_jurnal = v.id_jurnal;
          `,
          { replacements }
        );
      } catch (absenSyncErr) {
        console.error(
          'Error bulk syncing absen_kelas_santri during rekonsiliasi:',
          absenSyncErr
        );
      }
    }

    return {
      total_unlinked_in_db: totalUnlinkedInDb,
      batch_processed: unlinkedJurnals.length,
      total_updated:
        totalDirectMatch +
        totalTeacherClassMatch +
        totalTeacherJamMatch +
        totalSantriPlacementMatch,
      total_direct_match: totalDirectMatch,
      total_teacher_class_match: totalTeacherClassMatch,
      total_teacher_jam_match: totalTeacherJamMatch,
      total_santri_placement_match: totalSantriPlacementMatch,
      total_mislinked_repaired: totalMislinkedRepaired,
      total_petugas_reconciled: totalPetugasReconciled,
      total_unresolved: totalUnresolved,
      elapsed_ms: Date.now() - startTime,
    };
  }

  public async getKepesantrenanLevelTwo(
    tanggal?: string,
    tanggal_mulai?: string,
    tanggal_selesai?: string
  ) {
    let dateFilter: any;
    let dateTimeFilter: any;
    let startD: string;
    let endD: string;

    if (tanggal_mulai && tanggal_selesai) {
      dateFilter = { [Op.between]: [tanggal_mulai, tanggal_selesai] };
      dateTimeFilter = {
        [Op.between]: [
          `${tanggal_mulai} 00:00:00`,
          `${tanggal_selesai} 23:59:59`,
        ],
      };
      startD = tanggal_mulai;
      endD = tanggal_selesai;
    } else {
      const targetDate = tanggal || moment().tz(TIMEZONE).format('YYYY-MM-DD');
      dateFilter = targetDate;
      dateTimeFilter = {
        [Op.between]: [`${targetDate} 00:00:00`, `${targetDate} 23:59:59`],
      };
      startD = targetDate;
      endD = targetDate;
    }

    const conn = await rawQuery.getConnection();

    const summaryQuery = fs.readFileSync(
      path.join(process.cwd(), 'src/database/sql/kepesantrenan-level-two.sql'),
      'utf8'
    );

    const levelTwoStats = await conn.query(summaryQuery, {
      type: QueryTypes.SELECT,
    });

    return levelTwoStats[0];
  }

  public async getFormalLevelTwo(
    tanggal?: string,
    tanggal_mulai?: string,
    tanggal_selesai?: string
  ) {
    let dateFilter: any;
    let dateTimeFilter: any;
    let startD: string;
    let endD: string;

    if (tanggal_mulai && tanggal_selesai) {
      dateFilter = { [Op.between]: [tanggal_mulai, tanggal_selesai] };
      dateTimeFilter = {
        [Op.between]: [
          `${tanggal_mulai} 00:00:00`,
          `${tanggal_selesai} 23:59:59`,
        ],
      };
      startD = tanggal_mulai;
      endD = tanggal_selesai;
    } else {
      const targetDate = tanggal || moment().tz(TIMEZONE).format('YYYY-MM-DD');
      dateFilter = targetDate;
      dateTimeFilter = {
        [Op.between]: [`${targetDate} 00:00:00`, `${targetDate} 23:59:59`],
      };
      startD = targetDate;
      endD = targetDate;
    }

    const conn = await rawQuery.getConnection();

    const summaryQuery = fs.readFileSync(
      path.join(process.cwd(), 'src/database/sql/formal-level-two.sql'),
      'utf8'
    );

    const levelTwoStats = await conn.query(summaryQuery, {
      type: QueryTypes.SELECT,
    });

    return levelTwoStats[0];
  }

  public async getNonFormalLevelTwo(
    tanggal?: string,
    tanggal_mulai?: string,
    tanggal_selesai?: string
  ) {
    let dateFilter: any;
    let dateTimeFilter: any;
    let startD: string;
    let endD: string;

    if (tanggal_mulai && tanggal_selesai) {
      dateFilter = { [Op.between]: [tanggal_mulai, tanggal_selesai] };
      dateTimeFilter = {
        [Op.between]: [
          `${tanggal_mulai} 00:00:00`,
          `${tanggal_selesai} 23:59:59`,
        ],
      };
      startD = tanggal_mulai;
      endD = tanggal_selesai;
    } else {
      const targetDate = tanggal || moment().tz(TIMEZONE).format('YYYY-MM-DD');
      dateFilter = targetDate;
      dateTimeFilter = {
        [Op.between]: [`${targetDate} 00:00:00`, `${targetDate} 23:59:59`],
      };
      startD = targetDate;
      endD = targetDate;
    }

    const conn = await rawQuery.getConnection();

    const summaryQuery = fs.readFileSync(
      path.join(process.cwd(), 'src/database/sql/non-formal-level-two.sql'),
      'utf8'
    );

    const levelTwoStats = await conn.query(summaryQuery, {
      type: QueryTypes.SELECT,
    });

    return levelTwoStats[0];
  }

  public async getKeuanganLevelTwo(
    tanggal?: string,
    tanggal_mulai?: string,
    tanggal_selesai?: string
  ) {
    let dateFilter: any;
    let dateTimeFilter: any;
    let startD: string;
    let endD: string;

    if (tanggal_mulai && tanggal_selesai) {
      dateFilter = { [Op.between]: [tanggal_mulai, tanggal_selesai] };
      dateTimeFilter = {
        [Op.between]: [
          `${tanggal_mulai} 00:00:00`,
          `${tanggal_selesai} 23:59:59`,
        ],
      };
      startD = tanggal_mulai;
      endD = tanggal_selesai;
    } else {
      const targetDate = tanggal || moment().tz(TIMEZONE).format('YYYY-MM-DD');
      dateFilter = targetDate;
      dateTimeFilter = {
        [Op.between]: [`${targetDate} 00:00:00`, `${targetDate} 23:59:59`],
      };
      startD = targetDate;
      endD = targetDate;
    }

    const conn = await rawQuery.getConnection();

    const summaryQuery = fs.readFileSync(
      path.join(process.cwd(), 'src/database/sql/keuangan-level-two.sql'),
      'utf8'
    );

    const levelTwoStats = await conn.query(summaryQuery, {
      type: QueryTypes.SELECT,
    });

    return levelTwoStats[0];
  }
}


export const service = new Service();
