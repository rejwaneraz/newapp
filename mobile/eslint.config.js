const expo = require('eslint-config-expo/flat');
module.exports = [...expo, { ignores: ['android/**', 'node_modules/**'] }, { rules: { 'react-hooks/exhaustive-deps': 'off' } }];
