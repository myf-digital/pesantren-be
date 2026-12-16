'use strict';

import { QueryInterface, DataTypes } from 'sequelize';

export const up = async (queryInterface: QueryInterface) => {
  return queryInterface.sequelize.transaction(async (transaction) => {
    const tableDesc: any = await queryInterface.describeTable('rapot_santri');

    if (tableDesc.file_rapot) {
      await queryInterface.changeColumn(
        'rapot_santri',
        'file_rapot',
        {
          type: DataTypes.STRING,
          allowNull: true,
        },
        { transaction }
      );

      await queryInterface.sequelize.query(
        "UPDATE rapot_santri SET file_rapot = NULL WHERE TRIM(file_rapot) = ''",
        { transaction }
      );
    }
  });
};

export const down = async (queryInterface: QueryInterface) => {
  return queryInterface.sequelize.transaction(async (transaction) => {
    const tableDesc: any = await queryInterface.describeTable('rapot_santri');

    if (tableDesc.file_rapot) {
      await queryInterface.sequelize.query(
        "UPDATE rapot_santri SET file_rapot = '' WHERE file_rapot IS NULL",
        { transaction }
      );

      await queryInterface.changeColumn(
        'rapot_santri',
        'file_rapot',
        {
          type: DataTypes.STRING,
          allowNull: false,
        },
        { transaction }
      );
    }
  });
};
