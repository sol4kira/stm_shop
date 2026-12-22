-- Canonical schema for STM Shop.
--
-- This file is the only provisioning source. Apply it to an EMPTY MySQL
-- 8.0.16+ database (CHECK constraints are enforced from 8.0.16):
--
--   mysql -u root -p < DataBase/schema.sql
--
-- Re-running against an existing database fails on CREATE TABLE on purpose:
-- drop the database first for a clean rebuild. There are no migration files
-- yet because there is no production data worth preserving.

CREATE DATABASE IF NOT EXISTS stm_shop
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

USE stm_shop;

-- ---------------------------------------------------------------------------
-- Parties
-- ---------------------------------------------------------------------------

-- customerId 0 is the permanent "Walk-in Customer" row seeded at the bottom of
-- this file. Real customers start at id 1. isActive is the soft-delete flag:
-- deleting a customer archives it instead of breaking sale history.
CREATE TABLE customer (
    customerId          int          NOT NULL AUTO_INCREMENT,
    customerName        varchar(120) NOT NULL,
    customerPhoneNumber varchar(20)  NOT NULL DEFAULT '',
    customerTin         varchar(64)  NOT NULL DEFAULT '',
    customerCompany     varchar(120) NOT NULL DEFAULT '',
    isActive            tinyint(1)   NOT NULL DEFAULT 1,
    PRIMARY KEY (customerId),
    INDEX idx_customer_active (isActive),
    CHECK (isActive IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Every purchase names a registered supplier; there is no default party.
CREATE TABLE supplier (
    supplierId          int          NOT NULL AUTO_INCREMENT,
    supplierName        varchar(120) NOT NULL,
    supplierPhoneNumber varchar(20)  NOT NULL DEFAULT '',
    supplierTin         varchar(64)  NOT NULL DEFAULT '',
    supplierCompany     varchar(120) NOT NULL DEFAULT '',
    isActive            tinyint(1)   NOT NULL DEFAULT 1,
    PRIMARY KEY (supplierId),
    INDEX idx_supplier_active (isActive),
    CHECK (isActive IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Products
-- ---------------------------------------------------------------------------

-- isActive tracks the archive state (soft delete). It is independent of stock:
-- a product with quantity 0 is out of stock but still active. Only the
-- Archive/Restore action changes isActive.
--
-- productUnit is the product's one fixed stock and selling unit:
-- 'ctn' = carton, 'pec' = piece, 'mt' = meter. Quantities store up to three
-- decimals for meters; the API enforces whole numbers for carton and piece.
CREATE TABLE product (
    productId              int           NOT NULL AUTO_INCREMENT,
    productName            varchar(120)  NOT NULL,
    productPurchasingPrice decimal(10,2) NOT NULL,
    productSellingPrice    decimal(10,2) NOT NULL,
    color                  varchar(20)   NOT NULL DEFAULT '',
    productType            varchar(100)  NOT NULL,
    productUnit            enum('ctn','pec','mt') NOT NULL DEFAULT 'pec',
    productQuantity        decimal(12,3) NOT NULL DEFAULT 0,
    productDescription     varchar(255)  NOT NULL DEFAULT '',
    isActive               tinyint(1)    NOT NULL DEFAULT 1,
    PRIMARY KEY (productId),
    INDEX idx_product_active (isActive),
    CHECK (productPurchasingPrice >= 0),
    CHECK (productSellingPrice >= 0),
    CHECK (productQuantity >= 0),
    CHECK (isActive IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Sales
-- ---------------------------------------------------------------------------

CREATE TABLE sale (
    saleId          int           NOT NULL AUTO_INCREMENT,
    saleDate        datetime      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    saleTotalAmount decimal(10,2) NOT NULL DEFAULT 0,
    customerId      int           NOT NULL,
    requestId       varchar(64)   NULL,
    PRIMARY KEY (saleId),
    UNIQUE KEY uq_sale_request (requestId),
    INDEX idx_sale_date (saleDate),
    INDEX idx_sale_customer (customerId),
    CHECK (saleTotalAmount >= 0),
    CONSTRAINT fk_sale_customer
        FOREIGN KEY (customerId) REFERENCES customer (customerId) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ProductId keeps its historical casing because the API returns these rows
-- through SELECT * and the detail views read item.ProductId.
CREATE TABLE sale_item (
    saleItemId int           NOT NULL AUTO_INCREMENT,
    salePrice  decimal(10,2) NOT NULL,
    quantity   decimal(12,3) NOT NULL,
    ProductId  int           NOT NULL,
    saleId     int           NOT NULL,
    PRIMARY KEY (saleItemId),
    INDEX idx_sale_item_sale (saleId),
    INDEX idx_sale_item_product (ProductId),
    CHECK (salePrice >= 0),
    CHECK (quantity > 0),
    CONSTRAINT fk_sale_item_product
        FOREIGN KEY (ProductId) REFERENCES product (productId) ON DELETE RESTRICT,
    CONSTRAINT fk_sale_item_sale
        FOREIGN KEY (saleId) REFERENCES sale (saleId) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE sale_payment (
    salePaymentId     int           NOT NULL AUTO_INCREMENT,
    salePaymentDate   datetime      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    salePaymentType   enum('cash','mobile_banking','credit') NOT NULL,
    salePaymentAmount decimal(10,2) NOT NULL,
    saleId            int           NOT NULL,
    PRIMARY KEY (salePaymentId),
    INDEX idx_sale_payment_sale (saleId),
    CHECK (salePaymentAmount >= 0),
    CONSTRAINT fk_sale_payment_sale
        FOREIGN KEY (saleId) REFERENCES sale (saleId) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- saleCreditAmount is the remaining balance. saleCreditOriginalAmount is what
-- was borrowed, retained so a report can show "paid X of Y".
CREATE TABLE sale_credit (
    saleCreditId             int           NOT NULL AUTO_INCREMENT,
    saleCreditAmount         decimal(10,2) NOT NULL,
    saleCreditOriginalAmount decimal(10,2) NOT NULL,
    saleId                   int           NOT NULL,
    customerId               int           NOT NULL,
    PRIMARY KEY (saleCreditId),
    INDEX idx_sale_credit_customer (customerId),
    INDEX idx_sale_credit_sale (saleId),
    CHECK (saleCreditAmount >= 0),
    CHECK (saleCreditOriginalAmount >= 0),
    CONSTRAINT fk_sale_credit_sale
        FOREIGN KEY (saleId) REFERENCES sale (saleId) ON DELETE RESTRICT,
    CONSTRAINT fk_sale_credit_customer
        FOREIGN KEY (customerId) REFERENCES customer (customerId) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE sale_credit_payment (
    saleCreditPaymentId     int           NOT NULL AUTO_INCREMENT,
    saleCreditPaymentDate   datetime      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    saleCreditPaymentAmount decimal(10,2) NOT NULL,
    saleCreditId            int           NOT NULL,
    requestId               varchar(64)   NULL,
    PRIMARY KEY (saleCreditPaymentId),
    UNIQUE KEY uq_sale_credit_payment_request (saleCreditId, requestId),
    INDEX idx_sale_credit_payment_credit (saleCreditId),
    CHECK (saleCreditPaymentAmount > 0),
    CONSTRAINT fk_sale_credit_payment_credit
        FOREIGN KEY (saleCreditId) REFERENCES sale_credit (saleCreditId) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Purchases
-- ---------------------------------------------------------------------------

CREATE TABLE purchase (
    purchaseId          int           NOT NULL AUTO_INCREMENT,
    purchaseDate        datetime      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    purchaseTotalAmount decimal(10,2) NOT NULL DEFAULT 0,
    supplierId          int           NOT NULL,
    requestId           varchar(64)   NULL,
    PRIMARY KEY (purchaseId),
    UNIQUE KEY uq_purchase_request (requestId),
    INDEX idx_purchase_date (purchaseDate),
    INDEX idx_purchase_supplier (supplierId),
    CHECK (purchaseTotalAmount >= 0),
    CONSTRAINT fk_purchase_supplier
        FOREIGN KEY (supplierId) REFERENCES supplier (supplierId) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE purchase_item (
    purchaseItemId int           NOT NULL AUTO_INCREMENT,
    purchasePrice  decimal(10,2) NOT NULL,
    quantity       decimal(12,3) NOT NULL,
    ProductId      int           NOT NULL,
    purchaseId     int           NOT NULL,
    PRIMARY KEY (purchaseItemId),
    INDEX idx_purchase_item_purchase (purchaseId),
    INDEX idx_purchase_item_product (ProductId),
    CHECK (purchasePrice >= 0),
    CHECK (quantity > 0),
    CONSTRAINT fk_purchase_item_product
        FOREIGN KEY (ProductId) REFERENCES product (productId) ON DELETE RESTRICT,
    CONSTRAINT fk_purchase_item_purchase
        FOREIGN KEY (purchaseId) REFERENCES purchase (purchaseId) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE purchase_payment (
    purchasePaymentId     int           NOT NULL AUTO_INCREMENT,
    purchasePaymentDate   datetime      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    purchasePaymentType   enum('cash','mobile_banking','credit') NOT NULL,
    purchasePaymentAmount decimal(10,2) NOT NULL,
    purchaseId            int           NOT NULL,
    PRIMARY KEY (purchasePaymentId),
    INDEX idx_purchase_payment_purchase (purchaseId),
    CHECK (purchasePaymentAmount >= 0),
    CONSTRAINT fk_purchase_payment_purchase
        FOREIGN KEY (purchaseId) REFERENCES purchase (purchaseId) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE purchase_credit (
    purchaseCreditId             int           NOT NULL AUTO_INCREMENT,
    purchaseCreditAmount         decimal(10,2) NOT NULL,
    purchaseCreditOriginalAmount decimal(10,2) NOT NULL,
    purchaseId                   int           NOT NULL,
    supplierId                   int           NOT NULL,
    PRIMARY KEY (purchaseCreditId),
    INDEX idx_purchase_credit_supplier (supplierId),
    INDEX idx_purchase_credit_purchase (purchaseId),
    CHECK (purchaseCreditAmount >= 0),
    CHECK (purchaseCreditOriginalAmount >= 0),
    CONSTRAINT fk_purchase_credit_purchase
        FOREIGN KEY (purchaseId) REFERENCES purchase (purchaseId) ON DELETE RESTRICT,
    CONSTRAINT fk_purchase_credit_supplier
        FOREIGN KEY (supplierId) REFERENCES supplier (supplierId) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE purchase_credit_payment (
    purchaseCreditPaymentId     int           NOT NULL AUTO_INCREMENT,
    purchaseCreditPaymentDate   datetime      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    purchaseCreditPaymentAmount decimal(10,2) NOT NULL,
    purchaseCreditId            int           NOT NULL,
    requestId                   varchar(64)   NULL,
    PRIMARY KEY (purchaseCreditPaymentId),
    UNIQUE KEY uq_purchase_credit_payment_request (purchaseCreditId, requestId),
    INDEX idx_purchase_credit_payment_credit (purchaseCreditId),
    CHECK (purchaseCreditPaymentAmount > 0),
    CONSTRAINT fk_purchase_credit_payment_credit
        FOREIGN KEY (purchaseCreditId) REFERENCES purchase_credit (purchaseCreditId) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Authentication
-- ---------------------------------------------------------------------------

-- One account per person. 'owner' gets the full interface; 'sales' gets the
-- restricted sales interface. The first account defaults to owner.
CREATE TABLE shopkeeper (
    shopkeeperId int          NOT NULL AUTO_INCREMENT,
    username     varchar(64)  NOT NULL,
    passwordHash varchar(255) NOT NULL,
    role         enum('owner','sales') NOT NULL DEFAULT 'owner',
    createdAt    timestamp    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (shopkeeperId),
    UNIQUE KEY uq_shopkeeper_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Shop-wide configuration (key/value). max_customer_debt is the outstanding
-- customer credit threshold in ETB above which a new credit sale is blocked.
CREATE TABLE shop_setting (
    settingKey   varchar(64)  NOT NULL,
    settingValue varchar(255) NOT NULL,
    updatedAt    timestamp    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (settingKey)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Server-side sessions. tokenHash is the SHA-256 of the random cookie token;
-- csrfToken is returned to the authenticated client and required on writes.
-- Sessions belong to the login, so they are removed with it.
CREATE TABLE session (
    tokenHash    char(64) NOT NULL,
    shopkeeperId int      NOT NULL,
    csrfToken    char(64) NOT NULL,
    createdAt    timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (tokenHash),
    INDEX idx_session_shopkeeper (shopkeeperId),
    INDEX idx_session_created (createdAt),
    CONSTRAINT fk_session_shopkeeper
        FOREIGN KEY (shopkeeperId) REFERENCES shopkeeper (shopkeeperId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Sentinels
-- ---------------------------------------------------------------------------

-- MySQL reads 0 on an AUTO_INCREMENT column as "pick the next id" unless
-- NO_AUTO_VALUE_ON_ZERO is active. Enable it for this session only so the
-- walk-in row really lands on id 0, then restore the server's mode.
SET @previous_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = CONCAT_WS(',', NULLIF(@previous_sql_mode, ''), 'NO_AUTO_VALUE_ON_ZERO');

INSERT IGNORE INTO customer (customerId, customerName, customerPhoneNumber, isActive)
VALUES (0, 'Walk-in Customer', '', 1);

SET SESSION sql_mode = @previous_sql_mode;

-- Real customers start at 1 (the walk-in row is 0), matching the frontend's
-- customerId === 0 sentinel.
ALTER TABLE customer AUTO_INCREMENT = 1;

-- Default outstanding customer credit limit in ETB (50,000.00).
INSERT INTO shop_setting (settingKey, settingValue)
VALUES ('max_customer_debt', '50000.00');
