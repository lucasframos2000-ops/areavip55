-- Área VIP Barbearia — tabela de clientes
-- Compatível com MySQL 8.0 / MariaDB 11.4 no ProFreeHost.
-- Não armazene senhas em texto puro. O campo password_hash recebe apenas
-- hashes scrypt$... gerados pelo servidor atual ou por um backend seguro.

CREATE TABLE IF NOT EXISTS `areavip_users` (
  `id` VARCHAR(191) NOT NULL,
  `name` VARCHAR(255) NOT NULL,
  `email` VARCHAR(320) NOT NULL,
  `phone` VARCHAR(64) NOT NULL DEFAULT '',
  `role` VARCHAR(32) NOT NULL DEFAULT 'CLIENT',
  `password_hash` TEXT NULL,
  `avatar_url` TEXT NULL,
  `google_linked` TINYINT(1) NOT NULL DEFAULT 0,
  `google_uid` VARCHAR(191) NULL,
  `created_at` DATETIME(3) NOT NULL,
  `updated_at` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_areavip_users_email` (`email`),
  UNIQUE KEY `uq_areavip_users_google_uid` (`google_uid`),
  KEY `idx_areavip_users_phone` (`phone`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Exemplo de cadastro sem senha. Substitua os valores somente se necessário.
-- Não use este exemplo para criar uma senha.
-- INSERT INTO `areavip_users`
-- (`id`, `name`, `email`, `phone`, `role`, `password_hash`, `google_linked`, `created_at`)
-- VALUES
-- ('ID_UNICO_DO_CLIENTE', 'Nome do Cliente', 'email@exemplo.com', '', 'CLIENT', NULL, 0, UTC_TIMESTAMP(3));

-- O cliente Lucas já possui o código de indicação LUCAS-VIP20 no app.
-- Códigos de indicação não são armazenados nesta tabela; são calculados e
-- validados pelo backend contra os clientes cadastrados.
